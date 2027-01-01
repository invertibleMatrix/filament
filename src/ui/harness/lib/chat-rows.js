// @ts-check
// A machine's chats as they are told away from its own page (the remote desk of 11-22, and the phone's of 12-28): a row
// of its chats' list read into what a row elsewhere names — its title, its project, its folder, its marks, the chat it
// is a thread of, where it runs or went —, the newest of them with those they stand by, where each works in its own left
// bar's words, and how its newest turn ended. The desktop app reads another machine's lists into these
// (desktop/lib/watch.js), and a machine tells its own by them (lib/feed-rows.js), so both say one chat one way. No page
// and no request: what it is given may be another machine's Filament's, of any version, and each field is checked.
import { pinnedRows, threadParent } from "../../rules/threads.js";
import { apartMark, branchWords, whereLine } from "./labels.js";
import { stayRow } from "./now.js";
import { appSaid } from "./space-dashboards.js";

/** The newest chats told of a machine; with them, whatever their age, those a pin or a thread stands by (`deskRecent`). */
const RECENT_MOST = 500;

/**
 * @typedef {{ standing: "held" | "given", to: { id: string, name: string }, at: number }} DeskAway  where a chat of the
 *   machine's is now, that it holds a copy of (services/chat-owner.js): on its way there, or that machine's since `at`
 * @typedef {{ away?: DeskAway, chain: string, title: string, project: string, projectId: string, cwd: string, when: number, created?: number, unread: boolean, pinned: boolean, fresh?: true, threadOf: string | null, from: string, fromDepth?: number, remoteKey: string | null, ranOn: object | null, kind: "interactive" | "fork" | "team", threadUnder?: string, threadOfName?: string, shelved?: true, last?: { fact: string, failed: boolean, at: number }, runsOn?: import("./desk.js").RunsOn, leadThere?: import("./desk.js").LeadThere, where?: import("./desk.js").Said, apart?: import("./desk.js").Said, branch?: string }} DeskChat
 *   a chat of the machine's as the desk lists it (the remote desk of 11-22): its title, its project's name and id, its
 *   folder, its newest moment and when it began (ms), its marks, the chat a thread of it is under, whose agents started it (another
 *   machine's, by name) and, that machine one of the person's own, how deep it stands among the threads (`fromDepth`), its repository's remote's key (null: none, or not known yet), what its newest turn ran on as
 *   its list says it (the page reads each part, src/ui/harness/lib/desk.js), and its kind (`team`: a team's
 *   on a chat's side). Where it has them: where it works, what that place holds not on main yet and its folder's branch,
 *   in its own bar's words (`where`, `apart`, `branch`); of a thread that runs on another machine, which and what chat
 *   there (`runsOn`), and of one a chat of another machine's started, that machine and chat (`leadThere`); that no turn
 *   of it ran yet (`fresh`); of a thread whose lead is archived there, the chat it stands under (`threadUnder`) and its
 *   lead's name (`threadOfName`); of one whose project is archived there, that (`shelved`); of one whose newest turn did
 *   not finish, how it ended (`last`, lib/now.js `stayRow`'s words), while its runs list still says it; of one archived,
 *   that (`archived`: told by the Archived view's read alone)
 * @typedef {{ open: number, apps: import("./space-dashboards.js").AppSaid[], routines?: { failed: boolean }, watchers?: { failed: boolean } }} SpaceSaid
 *   a project's Space as its own left bar's rows say it: its board's open tasks, its apps, whether its routines or its
 *   watchers fail — each where it has any
 * @typedef {{ id: string, name: string, cwd: string, archived?: true, own?: true, space?: SpaceSaid, back?: true }} ProjectSaid
 *   a project of the machine's: its folder, whether it is a Space of the person's own, its Space, and that a deleted one
 *   waits to be brought back
 */

/**
 * The rows of a list as a row is read: objects alone — another machine's Filament, of another version or none of ours,
 * answers what it likes, and a null among its rows threw out the whole tick, this computer's look with it (the review
 * of p3-watch). @param {unknown} list @returns {any[]}
 */
export const rowsOf = (list) => (Array.isArray(list) ? list.filter((r) => !!r && typeof r === "object") : []);
/** The folder's last name. @param {string} p */
const placeName = (p) => String(p).replace(/[\\/]+$/, "").split(/[\\/]/).pop() || String(p);

/** A list row's newest moment: its whole one (`lastAt`), else its day. @param {any} s */
const whenOf = (s) => Number(s.lastAt) || Date.parse(String(s.when || "")) || 0;
/** What a list row says its newest turn ran on, where it says it as an object: its maker's mark leads its row. @param {any} s */
const ranOnSaid = (s) => (s.ranOn && typeof s.ranOn === "object" && !Array.isArray(s.ranOn) ? s.ranOn : null);

/** Where a list row says its chat is now, that this machine holds a copy of; null for one of its own. @param {any} s @returns {DeskAway | null} */
export const awaySaid = ({ away: a }) =>
  (a?.standing === "given" || a?.standing === "held") && typeof a.to?.id === "string" && a.to.id
    ? { standing: a.standing, to: { id: a.to.id.toLowerCase(), name: String(a.to.name || "") }, at: Number(a.at) || 0 }
    : null;
/**
 * Where a list row's thread runs on another machine (the row is its stand-in beside its lead, src/app/remote-threads.js
 * `standInOf`): that machine, its chat there and its state; null for a chat that runs here. @param {any} s
 * @returns {import("./desk.js").RunsOn | null}
 */
const runsOnSaid = ({ there: t }) =>
  typeof t?.chat === "string" && t.chat && typeof t.machine?.id === "string" && t.machine.id
    ? { machine: { id: t.machine.id.toLowerCase(), name: String(t.machine.name || "") }, chat: t.chat, state: String(t.state || "") }
    : null;
/** The machine and the chat there that started a list row's chat as a thread of it; null where none did. @param {any} s @returns {import("./desk.js").LeadThere | null} */
const leadSaid = ({ fromAgents: f }) => (typeof f?.lead?.chat === "string" && f.lead.chat ? { machine: String(f.machineId || "").toLowerCase(), chat: f.lead.chat } : null);
/** A folder's branch as a machine's `/git/where` reads it, its fields as they may be; null for one it could not read. @param {any} p */
export const placeRow = (p) => (p?.ok === true && typeof p.place === "string" && [p.main, p.branch, p.head, p.base].every((x) => x == null || typeof x === "string") ? p : null);
/** A list row marked unread, of a chat its machine still has: the mark on a copy left behind went with the chat. @param {any} s */
export const unreadSaid = (s) => !!s.unread && awaySaid(s)?.standing !== "given";

/**
 * The chats as the desk lists them, the newest first: what a row of the sidebar names, nothing more — another
 * machine's Filament, of another version, answers what it likes. `shelved`: its archived projects, by id; `archived`:
 * its archived chats too, as the Archived view lists them.
 * @param {Iterable<any>} sessions @param {ReadonlySet<string>} [shelved] @param {{ archived?: boolean }} [o] @returns {DeskChat[]}
 */
export const deskChats = (sessions, shelved = new Set(), { archived = false } = {}) =>
  [...sessions]
    .filter((s) => typeof s.id === "string" && s.id && (archived || !s.archived))
    .map((s) => ({
      ...(s.archived ? { archived: /** @type {const} */ (true) } : {}),
      chain: s.id,
      title: String(s.title || s.preview || "untitled"),
      project: placeName(String(s.projectName || s.cwd || "")) || "",
      projectId: typeof s.project === "string" ? s.project : "",
      cwd: typeof s.cwd === "string" ? s.cwd : "",
      when: whenOf(s),
      ...(Number(s.startedAt) ? { created: Number(s.startedAt) } : {}),
      unread: unreadSaid(s),
      pinned: !!s.pinned,
      ...(s.turns === 0 && !s.preview && !s.there ? { fresh: /** @type {const} */ (true) } : {}),
      ...(awaySaid(s) ? { away: /** @type {DeskAway} */ (awaySaid(s)) } : {}),
      threadOf: typeof s.threadOf === "string" && s.threadOf ? s.threadOf : null,
      ...(typeof s.threadUnder === "string" && s.threadUnder ? { threadUnder: s.threadUnder } : {}),
      ...(typeof s.threadOfName === "string" && s.threadOfName ? { threadOfName: s.threadOfName } : {}),
      ...(shelved.has(String(s.project || "")) ? { shelved: /** @type {const} */ (true) } : {}),
      from: typeof s.fromAgents?.name === "string" ? s.fromAgents.name : "",
      ...(Number.isInteger(s.fromAgents?.depth) ? { fromDepth: s.fromAgents.depth } : {}),
      ...(leadSaid(s) ? { leadThere: /** @type {import("./desk.js").LeadThere} */ (leadSaid(s)) } : {}),
      ...(runsOnSaid(s) ? { runsOn: /** @type {import("./desk.js").RunsOn} */ (runsOnSaid(s)) } : {}),
      remoteKey: typeof s.remoteKey === "string" && s.remoteKey ? s.remoteKey : null,
      ranOn: ranOnSaid(s),
      // A team's on a chat's side stands under that chat there, as a thread does: the desk lists neither on its own.
      kind: s.kind === "team" || s.kind === "fork" ? s.kind : "interactive",
    }))
    .sort((a, b) => b.when - a.when);

/**
 * The chats of a machine's whole list the desk is told of, the newest first: its newest (`RECENT_MOST`), and, whatever
 * their age, those that stand with them or by a pin as its own left bar has them — each pinned chat and its threads, and
 * the chats above any of these, by whose titles a thread says whose it is.
 * @param {readonly DeskChat[]} list  `deskChats`'s @returns {DeskChat[]}
 */
export function deskRecent(list) {
  if (list.length <= RECENT_MOST) return [...list];
  const rows = new Map(list.map((c) => [c.chain, { ...c, id: c.chain }]));
  const holds = (/** @type {string} */ id) => rows.has(id);
  /** @type {Set<string>} */
  const told = new Set();
  for (const id of [...list.slice(0, RECENT_MOST).map((c) => c.chain), ...pinnedRows([...rows.values()]).apart])
    for (let at = /** @type {string | null} */ (id); at && !told.has(at); at = threadParent(rows.get(at), holds)) told.add(at);
  return list.filter((c) => told.has(c.chain));
}

/** The most projects told of a machine. */
const PROJECTS_MOST = 300;
/** The most apps told of one Space. */
const APPS_MOST = 30;
/** A Space's app in words; none for one that is no app, as another machine's Filament may answer. @param {any} d @param {number} now */
const appOf = (d, now) => {
  try {
    return typeof d?.name === "string" && d.name ? [appSaid(d, now)] : [];
  } catch {
    return [];
  }
};
/** Of a list by a project's id, a project's own. @param {any} by @param {string} id */
const ofProject = (by, id) => (by && typeof by === "object" && Object.hasOwn(by, id) ? by[id] : undefined);

/**
 * A machine's projects as the desk lists them, each with its Space as that machine's own bar says it. The chats of no
 * project are none. @param {any} projects  `GET /memory/projects` @param {any} spaces  `GET /spaces`; null where it was not read
 * @param {number} now @returns {ProjectSaid[]}
 */
export function projectsSaid(projects, spaces, now) {
  /** @param {any} by @param {string} id */
  const fails = (by, id) => (ofProject(by, id) ? { failed: ofProject(by, id).failed === true } : null);
  const own = new Set(rowsOf(spaces?.own).map((o) => o.project));
  return rowsOf(projects?.projects)
    .filter((p) => typeof p.id === "string" && p.id && p.id !== "none" && !p.outside)
    .slice(0, PROJECTS_MOST)
    .map((p) => {
      const open = ofProject(spaces?.open, p.id);
      const [routines, watchers] = [fails(spaces?.routines, p.id), fails(spaces?.watchers, p.id)];
      return {
        id: p.id,
        name: String(p.name || p.cwd || p.id),
        cwd: typeof p.cwd === "string" ? p.cwd : "",
        ...(p.archived ? { archived: /** @type {const} */ (true) } : {}),
        ...(own.has(p.id) ? { own: /** @type {const} */ (true) } : {}),
        ...(open !== undefined
          ? { space: { open: Number(open) || 0, apps: rowsOf(ofProject(spaces.apps, p.id)).slice(0, APPS_MOST).flatMap((d) => appOf(d, now)), ...(routines ? { routines } : {}), ...(watchers ? { watchers } : {}) } }
          : ofProject(spaces?.back, p.id) ? { back: /** @type {const} */ (true) } : {}),
      };
    });
}

/**
 * Where a chat works and what its place holds not on main yet, in its own left bar's words (sidebar.js `placeMarks`),
 * and its folder's branch. @param {any} s  its row of the list @param {(folder: string) => any} of  a folder as git reads it
 * @returns {{ where?: import("./desk.js").Said, apart?: import("./desk.js").Said, branch?: string }}
 */
export function placeWords(s, of) {
  const at = s?.cwd ? of(s.cwd) : null;
  if (!at || s.there || awaySaid(s)) return {};
  const apart = apartMark(at);
  const where = whereLine({ cwd: s.cwd, places: Array.isArray(s.places) ? s.places : [] }, of, { lead: !!apart });
  const branch = branchWords(at);
  return { ...(where ? { where } : {}), ...(apart ? { apart } : {}), ...(branch ? { branch } : {}) };
}

/**
 * A chat as Now names it, from its row of the list and its place's words.
 * @param {any} s @param {ReturnType<typeof placeWords>} [words] @returns {import("./now.js").ChatFacts}
 */
export const chatFacts = (s, { where, apart } = {}) => ({
  title: String(s.title || s.preview || "untitled"),
  project: placeName(String(s.projectName || s.cwd || "")) || "",
  when: whenOf(s),
  unread: !!s.unread,
  ranOn: ranOnSaid(s),
  where: where || null,
  apart: apart || null,
});

/**
 * The chats with how their newest turn ended, where it failed or was stopped and the runs list still says so.
 * @param {readonly DeskChat[]} chats @param {readonly any[]} runs @param {(chain: string) => import("./now.js").ChatFacts | null} facts
 * @returns {DeskChat[]}
 */
export function withLast(chats, runs, facts) {
  const ran = new Set(runs.filter((r) => r?.kind === "agent-turn" || r?.kind === "coding-agent").map((r) => String(r.meta?.chain || "")));
  return chats.map((c) => {
    const r = ran.has(c.chain) ? stayRow(c.chain, 0, { runs, chats: facts }) : null;
    return r && r.group === "done" && r.fact !== "finished" ? { ...c, last: { fact: r.fact, failed: r.tone === "error", at: r.at } } : c;
  });
}
