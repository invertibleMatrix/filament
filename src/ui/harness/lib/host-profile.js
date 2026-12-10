// @ts-check
// Filament inside another program that shows this page and provides some of what the page otherwise draws itself (the
// JetBrains plugin of 12-10): the program names itself, the one project its window holds and what it provides in the
// page's address — `?host=jetbrains&name=Rider&project=<folder>&provides=files` —, read once as the page boots so
// nothing shows and then goes, and answers the page's calls through `window.filamentHost.call(op, args)`. One place
// decides what the page leaves to its host: each part asks the profile what the host provides, never the host's name.
// No profile — the desktop app, a browser, another machine's desk — and the page draws all of it itself.

/** What a host may provide in the page's place: a file's diff, opening files, a terminal, git, notifications. */
export const PROVIDES = Object.freeze(["diff", "files", "terminal", "git", "notify"]);

/**
 * @typedef {{ host: string, name: string, project: string, provides: ReadonlySet<string>, look: unknown, has: (what: string) => boolean }} HostProfile
 *   `host`: the program's kind, "" for none; `name`: its own name, for words ("Open in Rider"), the kind's where it
 *   says none; `project`: the folder its window holds, "" for none; `look`: its colours and fonts as it sent them (JSON
 *   read, null for none), which lib/host-look.js takes where they hold.
 */

/**
 * The profile a page's address says (`location.search`): none where it names no host, and only the names PROVIDES
 * knows — a host is never told to the page by a word it would read as something else.
 * @param {string} [search]
 * @returns {HostProfile}
 */
export function hostProfileOf(search = String(/** @type {any} */ (globalThis).location?.search || "")) {
  let host = "";
  let name = "";
  let project = "";
  /** @type {unknown} */
  let look = null;
  /** @type {Set<string>} */
  const provides = new Set();
  try {
    const p = new URLSearchParams(search);
    const named = String(p.get("host") || "");
    if (/^[a-z][a-z0-9-]{0,31}$/.test(named)) {
      host = named;
      const own = String(p.get("name") || "").trim();
      name = /^[\p{L}\p{N}][\p{L}\p{N} .+-]{0,39}$/u.test(own) ? own : named;
      project = String(p.get("project") || "").trim();
      for (const w of String(p.get("provides") || "").split(",")) if (PROVIDES.includes(w.trim())) provides.add(w.trim());
      const sent = p.get("look");
      if (sent && sent.length <= 4096) look = JSON.parse(sent);
    }
  } catch {}
  return Object.freeze({ host, name, project, provides, look, has: (/** @type {string} */ what) => provides.has(what) });
}

/** This page's profile, read once as it boots. */
export const HOST = hostProfileOf();

/** How long the page waits for its host's answer to a call before it does the thing itself. */
export const HOST_CALL_MS = 8000;

/**
 * Asks the host for `op` (`openFile`, `showDiff`, `openTerminal`, `refresh`, `label`): its answer once the host has
 * done it, or null where no host answers here, its call failed or it gave no answer within `within` ms — the caller
 * then does what the page does without one.
 * @param {string} op @param {Record<string, unknown>} [args] @param {any} [w] @param {number} [within]
 * @returns {Promise<any>}
 */
export async function hostCall(op, args = {}, w = globalThis, within = HOST_CALL_MS) {
  const call = w?.filamentHost?.call;
  if (typeof call !== "function") return null;
  /** @type {any} */
  let timer;
  try {
    return await Promise.race([
      Promise.resolve(call(op, args)).then((r) => r ?? true),
      new Promise((resolve) => { timer = setTimeout(() => resolve(null), within); }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Opens a file in the host's editor, at a line where one is named: true where the host provides files and took it;
 * false where it provides none or its call failed — the page then shows the file itself.
 * @param {string} path  a whole path @param {number} [line]  1-based
 */
export async function openInHost(path, line = 0) {
  if (!HOST.has("files") || !path) return false;
  return !!(await hostCall("openFile", { path, ...(line > 0 ? { line } : {}) }));
}

/**
 * A changed file of a place as the host's diff viewer reads it: the place git reads it in and its path there, a
 * rename's source, its whole path, and whether its last commit holds none.
 * @typedef {{ place: string, path: string, old: string | null, whole: string, added: boolean }} HostDiffFile
 */

/**
 * A place's changed files in the host's diff viewer, stepping from `at`: true where the host provides diffs and showed
 * them; false where it does not, and the page shows the diff itself.
 * @param {string} cwd  the chat's folder, under which the server reads the places @param {HostDiffFile[]} files @param {number} at
 */
export async function diffInHost(cwd, files, at) {
  if (!HOST.has("diff") || !cwd || !files.length) return false;
  return (await hostCall("showDiff", { cwd, files, at })) === true;
}

/**
 * A shell in the host's terminal, in `cwd`, its tab named `name`: true where the host provides a terminal and opened
 * one; false where it does not, and the page opens its own. @param {string} cwd @param {string} name
 */
export async function terminalInHost(cwd, name) {
  if (!HOST.has("terminal") || !cwd) return false;
  return (await hostCall("openTerminal", { cwd, name })) === true;
}

/** The most a host's words for the box may be: a long selection, not a file's worth sent by mistake. */
export const COMPOSE_MAX = 60_000;

/**
 * The words a host's `filamenthost` event sends for the message box (`detail.compose`: the IDE's Ask Filament on a
 * selection, Fix with Filament on a problem), as the box takes them; "" for none, an empty one, or one past COMPOSE_MAX.
 * @param {any} detail
 */
export function composedIn(detail) {
  const words = detail?.compose;
  return typeof words === "string" && words.trim() && words.length <= COMPOSE_MAX ? words : "";
}

/** The count to tell the host, and the one it was last told (`attentionInHost`): -1 for none. */
const attention = { wanted: 0, told: -1, hearing: false };

/**
 * How many of Now's rows need the person, in the host's project (the left bar keeps to it): the IDE marks its tool
 * window while any do. Told where the page has a host and the count moved — again as the host's bridge comes with the
 * page's load, which the host's `filamenthost` event follows (lib/host-look.js), and after a call that went unanswered.
 * @param {number} needs @param {any} [w] @param {import("./host-profile.js").HostProfile} [profile]
 */
export function attentionInHost(needs, w = globalThis, profile = HOST) {
  attention.wanted = Math.max(0, Math.round(Number(needs) || 0));
  if (!profile.host) return;
  if (!attention.hearing) {
    attention.hearing = true;
    w.addEventListener?.("filamenthost", () => {
      attention.told = -1;
      tellAttention(w);
    });
  }
  tellAttention(w);
}

/** @param {any} w */
function tellAttention(w) {
  const n = attention.wanted;
  if (n === attention.told || typeof w?.filamentHost?.call !== "function") return;
  attention.told = n;
  void hostCall("attention", { needs: n }, w).then((r) => {
    if (r === null && attention.told === n) attention.told = -1;
  });
}

/** @typedef {{ id: string, name: string, cwd: string }} HostProject */

/** Each profile's project as the server placed it (`confirmHostProject`): its answer once given, its question meanwhile. */
const placed = /** @type {WeakMap<HostProfile, { project?: HostProject | null, asking?: Promise<HostProject | null> }>} */ (new WeakMap());

/**
 * The project the host's folder stands in, once the server says it knows it (`POST /memory/projects/of`, `known`): the
 * plugin made the folder one before its page loaded, and a worktree's folder or a project's subfolder stands in its main
 * folder's. Null for no host, a share, or a folder no known project holds. The address's `project` is a word a link in a
 * chat's words can carry as well as the IDE can (the review of 12-11): the page keeps its bar to it, starts a chat in it
 * and takes it for a new chat's folder only once the server confirmed it here. Asked once a page; asked again after a
 * failure, which it throws.
 * @param {(path: string, init?: any) => Promise<any>} api @param {HostProfile} [profile]
 * @returns {Promise<HostProject | null>}
 */
export function confirmHostProject(api, profile = HOST) {
  if (!profile.project) return Promise.resolve(null);
  const p = placed.get(profile) || {};
  placed.set(profile, p);
  if (p.project !== undefined) return Promise.resolve(p.project);
  p.asking ??= api("/memory/projects/of", { method: "POST", body: { paths: [profile.project] } }).then(
    (r) => {
      const found = r?.projects?.[0];
      p.project = found?.id && found.known === true
        ? { id: String(found.id), name: String(found.name || found.cwd || found.id), cwd: String(found.cwd || profile.project) }
        : null;
      return p.project;
    },
    (e) => {
      p.asking = undefined;
      throw e;
    },
  );
  return p.asking;
}

/**
 * The host's folder as its address names it, once the server confirmed its project (`confirmHostProject`); "" before,
 * and for none. @param {HostProfile} [profile]
 */
export const hostFolder = (profile = HOST) => (placed.get(profile)?.project ? profile.project : "");
