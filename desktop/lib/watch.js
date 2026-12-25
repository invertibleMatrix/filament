// @ts-check
// The harness, watched from the tray (HarnessV3-Native NA3b): the chats that come to need you — a question, a
// permission, a plan waiting for your yes —, the turns that stop on an error, and the long ones that finish, for the
// app's notifications and its tray's tooltip. Read as the harness's left bar reads its Now, with the harness's own rows
// (src/ui/harness/lib/now.js, which needs no page): the runs list, each followed turn's newest events, the threads of
// the chats whose agents run, the chats' names. And the rows a project's dashboards bring to Your Space (S5b): read
// every 30 s, counted by project. What was there at the first look is not told, as an alert older than the app is not;
// nor what came while Filament went unseen (`OUTAGE_MS`). Every machine the window keeps beside this computer is watched
// the same, each its own watch (`createFleet`, the owner's remote Filament of 11-06, Part 3); each look gives its Now's
// rows and its chats too, which the desk — this computer's page — lists every machine's from (the remote desk of
// 11-22). Nothing here answers, starts or sends but a chat's unread mark on another machine. Plain Node (NA-D13);
// main.js asks it every 10 s.
import { FOLD_TAIL, blankFold, chainsWithThreads, foldEvents, nowRows, runsToFold, stayRow } from "../../src/ui/harness/lib/now.js";
import { apartMark, branchWords, whereLine } from "../../src/ui/harness/lib/labels.js";
import { pinnedRows, threadParent } from "../../src/ui/rules/threads.js";
import { readAgents } from "../../src/ui/harness/lib/agents-since.js";
import { pinnedFetch } from "../../src/cli/pinned.js";
import { machineWatch, pickRoute, rankOf } from "./machines.js";

/** How often the app watches. */
export const WATCH_MS = 10_000;
/**
 * Filament unseen longer than this — a restart, a machine away, this computer asleep — is an outage: what came meanwhile
 * is learned at the look that sees it again, not told, so a reconnect is no flood of notifications. Unseen is from the
 * end of the last look that saw it to the start of the next, so a slow look is no outage; and it falls between the
 * ticks, never on one (the review of p3-watch): two looks missed are none, what came in them told at the next — three are.
 */
export const OUTAGE_MS = 35_000;
/** A turn this long or longer that finishes is told; a shorter one is not. */
export const LONG_MS = 2 * 60_000;
/** The chats' names are read again this often, and at once for a chat the list does not hold yet. */
export const CHATS_MS = 60_000;
/** A chat's threads are read again this often while none of them runs (a waiting Apply, a question): as the harness. */
const THREADS_QUIET_MS = 30_000;
/** Your Space's rows are read this often (S5b): a dashboard's watch looks minutes apart, a source stops after three. */
export const SPACE_MS = 30_000;
/** The chats one read of the list asks for, and the most reads of it: a machine's chats are read whole, as its own left bar reads them. */
const CHATS_PAGE = 200;
const PAGES_MOST = 10;
/** Each with its repository's remote's key (`remotes=1`), by which the desk lists a repository's on every machine as one; a Filament from before leaves it out. */
const CHATS_PATH = `/memory/sessions?limit=${CHATS_PAGE}&kind=interactive,fork,team&remotes=1`;
/** The most chats one read of rows by their ids names, as the list's route takes them. */
const IDS_MOST = 100;
/** The newest chats whose folders' branches are read, how many folders a read names, and how long a read stands (`readPlaces`). */
const PLACED_MOST = 40;
const PLACES_PER_READ = 20;
const PLACES_MS = 60_000;
/** The newest chats the desk lists of a machine; with them, whatever their age, those a pin or a thread stands by (`deskRecent`). */
const RECENT_MOST = 500;
/** The most desk flags a machine's answer is read for. */
const FLAGS_MOST = 32;
/** Your Space's rows, without At a glance: the tray reads no dashboard's source. */
const SPACE_PATH = "/your-space?glance=0";

/**
 * A turn that ended since the last look: its chat, its words, whether it failed, how long it ran, and whether a
 * notification tells it (`told`: failed, or long).
 * @typedef {{ chain: string, title: string, project: string, failed: boolean, ms: number, told: boolean }} Ended
 * @typedef {import("../../src/ui/harness/lib/now.js").NowRow} NowRow
 * @typedef {{ project: string, count: number }} SpaceNew  how many rows came to Your Space since the last read, of one
 *   project, by its name
 * @typedef {{ standing: "held" | "given", to: { id: string, name: string }, at: number }} DeskAway  where a chat of the
 *   machine's is now, that it holds a copy of (services/chat-owner.js): on its way there, or that machine's since `at`
 * @typedef {{ away?: DeskAway, chain: string, title: string, project: string, projectId: string, cwd: string, when: number, unread: boolean, pinned: boolean, fresh?: true, threadOf: string | null, from: string, remoteKey: string | null, ranOn: object | null, kind: "interactive" | "fork" | "team", threadUnder?: string, threadOfName?: string, shelved?: true, last?: { fact: string, failed: boolean, at: number }, runsOn?: import("../../src/ui/harness/lib/desk.js").RunsOn, leadThere?: import("../../src/ui/harness/lib/desk.js").LeadThere, where?: import("../../src/ui/harness/lib/desk.js").Said, apart?: import("../../src/ui/harness/lib/desk.js").Said, branch?: string }} DeskChat
 *   a chat of the machine's as the desk lists it (the remote desk of 11-22): its title, its project's name and id, its
 *   folder, its newest moment (ms), its marks, the chat a thread of it is under, whose agents started it (another
 *   machine's, by name), its repository's remote's key (null: none, or not known yet), what its newest turn ran on as
 *   its list says it (the page reads each part, src/ui/harness/lib/desk.js), and its kind (`team`: a team's
 *   on a chat's side). Where it has them: where it works, what that place holds not on main yet and its folder's branch,
 *   in its own bar's words (`where`, `apart`, `branch`); of a thread that runs on another machine, which and what chat
 *   there (`runsOn`), and of one a chat of another machine's started, that machine and chat (`leadThere`); that no turn
 *   of it ran yet (`fresh`); of a thread whose lead is archived there, the chat it stands under (`threadUnder`) and its
 *   lead's name (`threadOfName`); of one whose project is archived there, that (`shelved`); of one whose newest turn did
 *   not finish, how it ended (`last`, lib/now.js `stayRow`'s words), while its runs list still says it
 * @typedef {{ needs: NowRow[], works: NowRow[], done: NowRow[] }} NowGroups  Now's three groups, as the harness's left bar has them
 * @typedef {{ needs: number, works: number, needsNew: NowRow[], ended: Ended[], spaceNew: SpaceNew[], rows: NowGroups, recent: DeskChat[], flags: string[] }} Look
 *   `rows`: its Now, Done's chats among them (the unread marks its list says); `recent`: its chats, the newest first;
 *   `flags`: what its Filament does for the desk (`deskFlagsOf`)
 */

/** A chat's own turn, not a sub-agent's run nor a replay. @param {any} r */
const isTurn = (r) => r?.kind === "agent-turn" || r?.kind === "coding-agent";
/**
 * The rows of a list as a row is read: objects alone — another machine's Filament, of another version or none of ours,
 * answers what it likes, and a null among its rows threw out the whole tick, this computer's look with it (the review
 * of p3-watch). @param {unknown} list @returns {any[]}
 */
const rowsOf = (list) => (Array.isArray(list) ? list.filter((r) => !!r && typeof r === "object") : []);
/** The folder's last name. @param {string} p */
const placeName = (p) => String(p).replace(/[\\/]+$/, "").split(/[\\/]/).pop() || String(p);

/** Where a chat opens in the harness: its chat, a thread's on its Sub Agents view. @param {{ chain: string, thread?: string | null }} r */
export const chatRoute = (r) => `#/task/${encodeURIComponent(r.chain)}${r.thread ? "/side" : ""}`;

/**
 * What a harness page's address shows, as the tick's note leaves it out of the machine showing in the window you are in
 * (notes.js `tickNote`): the chat at `#/task/<id>`, on any of its views (ui/harness/lib/router.js), and whether it is
 * Home (`#/your-space`). @param {string} url @returns {{ chat: string | null, home: boolean }}
 */
export const shownAt = (url) => {
  let hash = "";
  try {
    hash = new URL(String(url)).hash;
  } catch {}
  const m = /^#\/task\/([^/?#]+)(?:\/[a-z]+)?$/.exec(hash);
  let chat = null;
  if (m)
    try {
      chat = decodeURIComponent(m[1]);
    } catch {}
  return { chat, home: hash === "#/your-space" };
};

/** A list row's newest moment: its whole one (`lastAt`), else its day. @param {any} s */
const whenOf = (s) => Number(s.lastAt) || Date.parse(String(s.when || "")) || 0;
/** What a list row says its newest turn ran on, where it says it as an object: its maker's mark leads its row. @param {any} s */
const ranOnSaid = (s) => (s.ranOn && typeof s.ranOn === "object" && !Array.isArray(s.ranOn) ? s.ranOn : null);

/** Where a list row says its chat is now, that this machine holds a copy of; null for one of its own. @param {any} s @returns {DeskAway | null} */
const awaySaid = ({ away: a }) =>
  (a?.standing === "given" || a?.standing === "held") && typeof a.to?.id === "string" && a.to.id
    ? { standing: a.standing, to: { id: a.to.id.toLowerCase(), name: String(a.to.name || "") }, at: Number(a.at) || 0 }
    : null;
/**
 * Where a list row's thread runs on another machine (the row is its stand-in beside its lead, src/app/remote-threads.js
 * `standInOf`): that machine, its chat there and its state; null for a chat that runs here. @param {any} s
 * @returns {import("../../src/ui/harness/lib/desk.js").RunsOn | null}
 */
const runsOnSaid = ({ there: t }) =>
  typeof t?.chat === "string" && t.chat && typeof t.machine?.id === "string" && t.machine.id
    ? { machine: { id: t.machine.id.toLowerCase(), name: String(t.machine.name || "") }, chat: t.chat, state: String(t.state || "") }
    : null;
/** The machine and the chat there that started a list row's chat as a thread of it; null where none did. @param {any} s @returns {import("../../src/ui/harness/lib/desk.js").LeadThere | null} */
const leadSaid = ({ fromAgents: f }) => (typeof f?.lead?.chat === "string" && f.lead.chat ? { machine: String(f.machineId || "").toLowerCase(), chat: f.lead.chat } : null);
/** A folder's branch as a machine's `/git/where` reads it, its fields as they may be; null for one it could not read. @param {any} p */
const placeRow = (p) => (p?.ok === true && typeof p.place === "string" && [p.main, p.branch, p.head, p.base].every((x) => x == null || typeof x === "string") ? p : null);
/** A list row marked unread, of a chat its machine still has: the mark on a copy left behind went with the chat. @param {any} s */
const unreadSaid = (s) => !!s.unread && awaySaid(s)?.standing !== "given";

/**
 * The chats as the desk lists them, the newest first: what a row of the sidebar names, nothing more — another
 * machine's Filament, of another version, answers what it likes. `shelved`: its archived projects, by id.
 * @param {Iterable<any>} sessions @param {ReadonlySet<string>} [shelved] @returns {DeskChat[]}
 */
export const deskChats = (sessions, shelved = new Set()) =>
  [...sessions]
    .filter((s) => typeof s.id === "string" && s.id && !s.archived)
    .map((s) => ({
      chain: s.id,
      title: String(s.title || s.preview || "untitled"),
      project: placeName(String(s.projectName || s.cwd || "")) || "",
      projectId: typeof s.project === "string" ? s.project : "",
      cwd: typeof s.cwd === "string" ? s.cwd : "",
      when: whenOf(s),
      unread: unreadSaid(s),
      pinned: !!s.pinned,
      ...(s.turns === 0 && !s.preview && !s.there ? { fresh: /** @type {const} */ (true) } : {}),
      ...(awaySaid(s) ? { away: /** @type {DeskAway} */ (awaySaid(s)) } : {}),
      threadOf: typeof s.threadOf === "string" && s.threadOf ? s.threadOf : null,
      ...(typeof s.threadUnder === "string" && s.threadUnder ? { threadUnder: s.threadUnder } : {}),
      ...(typeof s.threadOfName === "string" && s.threadOfName ? { threadOfName: s.threadOfName } : {}),
      ...(shelved.has(String(s.project || "")) ? { shelved: /** @type {const} */ (true) } : {}),
      from: typeof s.fromAgents?.name === "string" ? s.fromAgents.name : "",
      ...(leadSaid(s) ? { leadThere: /** @type {import("../../src/ui/harness/lib/desk.js").LeadThere} */ (leadSaid(s)) } : {}),
      ...(runsOnSaid(s) ? { runsOn: /** @type {import("../../src/ui/harness/lib/desk.js").RunsOn} */ (runsOnSaid(s)) } : {}),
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

/**
 * What a machine's Filament does for the desk, by name (its GET /remote/me `desk`, the server's `DESK`): names alone —
 * another machine's Filament, of another version or none of ours, answers what it likes —; none from one from before.
 * @param {any} me @returns {string[]}
 */
export const deskFlagsOf = (me) =>
  Array.isArray(me?.desk) ? [...new Set(me.desk.filter((/** @type {unknown} */ f) => typeof f === "string" && /^[a-z][a-z0-9-]{0,39}$/.test(f)))].slice(0, FLAGS_MOST) : [];

/**
 * @param {{ call: (path: string, init?: any) => Promise<any>, now?: () => number, outageMs?: number, desk?: boolean }} o
 *   `call`: Filament's admin API by its path under `/api`, its answer read (a failure rejects); `outageMs`: how long
 *   unseen is an outage (Infinity: never — this computer's, which tells after a restart what the restart cut); `desk`:
 *   its chats are drawn on the desk, so the branches they work on are read too (`readPlaces`)
 */
export function createWatch({ call, now = () => Date.now(), outageMs = OUTAGE_MS, desk = false }) {
  /** runId → its fold. @type {Map<string, import("../../src/ui/harness/lib/now.js").RunFold>} */
  const folds = new Map();
  /** @type {Map<string, any[]>} */
  const threads = new Map();
  /** @type {Map<string, number>} */
  const threadsAt = new Map();
  /** @type {Map<string, any>} */
  let chats = new Map();
  let chatsAt = -Infinity;
  /** The chats whose rows are read again at the next look: a turn of theirs ended, or a mark of theirs changed there. @type {Set<string>} */
  const moved = new Set();
  /** Those asked for by their ids since the whole read and not listed: archived, or not a chat its list has. @type {Set<string>} */
  const unlisted = new Set();
  /** Its archived projects, by id, whose chats its own left bar lists nowhere. @type {Set<string>} */
  let shelved = new Set();
  /** The chats as the desk lists them, made anew as the list is read again (`deskRecent`). @type {DeskChat[]} */
  let recent = [];
  /** chain → its newest turn as the last look saw it. @type {Map<string, { id: string, status: string }>} */
  const turns = new Map();
  /** What needs you, as the last look saw it: a row and what it waits on. @type {Set<string>} */
  let needing = new Set();
  let primed = false;
  /** When the last look that found Filament answering ended. */
  let seenAt = -Infinity;
  /** @type {{ at: number, needs: number, works: number } | null} */
  let activity = null;
  /** Your Space's open rows as its last read saw them; null until its first read, which only learns. @type {Set<string> | null} */
  let spaceOpen = null;
  let spaceAt = -Infinity;
  /** Its chats' folders as its git reads them (`/git/where`), by folder, as last read. @type {Map<string, any>} */
  let places = new Map();
  let placesAt = -Infinity;
  /** What its Filament does for the desk as last read (`deskFlagsOf`), read again at the chats' pace. @type {string[]} */
  let flags = [];
  let flagsAt = -Infinity;

  /** Its desk flags read at the chats' pace; a read that fails keeps the last. @param {number} t */
  async function readFlags(t) {
    if (t - flagsAt < CHATS_MS) return;
    const me = await call("/remote/me").catch(() => null);
    if (me) [flags, flagsAt] = [deskFlagsOf(me), t];
  }

  /**
   * Your Space read at its pace (S5b, A8): the rows Filament keeps that are open now and were not at its last read,
   * counted by project — a row put off that comes back by itself is new again. None at its first read, nor between.
   * @param {number} t @returns {Promise<SpaceNew[]>}
   */
  async function readSpace(t) {
    if (t - spaceAt < SPACE_MS) return [];
    const r = await call(SPACE_PATH).catch(() => null);
    if (!r) return [];
    spaceAt = t;
    const names = new Map(rowsOf(r.projects).map((p) => [String(p.id), String(p.name || "")]));
    const open = rowsOf(r.needs).filter((n) => n.state === "open");
    const key = (/** @type {any} */ n) => `${n.project}\n${n.id}`;
    const was = spaceOpen;
    spaceOpen = new Set(open.map(key));
    if (!was) return [];
    /** @type {Map<string, number>} */
    const by = new Map();
    for (const n of open) {
      if (was.has(key(n))) continue;
      const name = names.get(String(n.project)) || "a project";
      by.set(name, (by.get(name) || 0) + 1);
    }
    return [...by].map(([project, count]) => ({ project, count }));
  }

  /**
   * The folders its newest chats work in, and those their agents wrote in, read as its own left bar reads them, so a row
   * here says the branch it says there. Each is a few git processes there, so the newest alone, at a slow pace, and no
   * look waits for them: the next one says them. @param {number} t
   */
  async function readPlaces(t) {
    if (t - placesAt < PLACES_MS || !recent.length) return;
    placesAt = t;
    const listed = recent.slice(0, PLACED_MOST).map((c) => chats.get(c.chain)).filter((s) => s && !s.there && !awaySaid(s));
    const own = new Set(listed.map((s) => s.cwd).filter((f) => typeof f === "string" && f));
    const wrote = new Set(listed.flatMap((s) => (Array.isArray(s.places) ? s.places : [])).filter((f) => typeof f === "string" && f && !own.has(f)));
    /** @type {Map<string, any>} */
    const read = new Map();
    for (const [folders, apart] of /** @type {[string[], string][]} */ ([[[...own], "apart=1&"], [[...wrote].slice(0, PLACED_MOST), ""]]))
      for (let i = 0; i < folders.length; i += PLACES_PER_READ) {
        const part = folders.slice(i, i + PLACES_PER_READ);
        const r = await call(`/git/where?${apart}${part.map((f) => `cwd=${encodeURIComponent(f)}`).join("&")}`).catch(() => null);
        for (const f of part) read.set(f, r ? placeRow(r.places?.[f]) : places.get(f) || null);
      }
    places = read;
  }
  /** Where a chat works and what its place holds not on main yet, in its own left bar's words (sidebar.js `placeMarks`), and its folder's branch. @param {any} s */
  function placeWords(s) {
    const of = (/** @type {string} */ f) => places.get(f) || null;
    const at = s?.cwd ? of(s.cwd) : null;
    if (!at || s.there || awaySaid(s)) return {};
    const apart = apartMark(at);
    const where = whereLine({ cwd: s.cwd, places: Array.isArray(s.places) ? s.places : [] }, of, { lead: !!apart });
    const branch = branchWords(at);
    return { ...(where ? { where } : {}), ...(apart ? { apart } : {}), ...(branch ? { branch } : {}) };
  }

  /** @param {string} chain @returns {import("../../src/ui/harness/lib/now.js").ChatFacts | null} */
  const facts = (chain) => {
    const s = chats.get(chain);
    if (!s) return null;
    const { where, apart } = placeWords(s);
    return { title: String(s.title || s.preview || "untitled"), project: placeName(String(s.projectName || s.cwd || "")) || "", when: whenOf(s), unread: !!s.unread, ranOn: ranOnSaid(s), where: where || null, apart: apart || null };
  };
  /** @param {any} r */
  async function readFold(r) {
    const had = folds.get(r.id);
    if (had && r.status === "paused") return;
    const f = had || blankFold();
    const since = Math.max(f.n, (Number(r.events) || 0) - FOLD_TAIL);
    const page = await call(`/runs/${encodeURIComponent(r.id)}/events?since=${since}&limit=${FOLD_TAIL}`).catch(() => null);
    if (!page) return;
    foldEvents(f, rowsOf(page.events));
    folds.set(r.id, f);
  }
  /** @param {string} chain */
  async function readThreads(chain) {
    // As the rows that moved since the last read of the chat's list (`readAgents`, the slowness of 11-02).
    const r = await readAgents(chain, call).catch(() => null);
    threadsAt.set(chain, now());
    if (r) threads.set(chain, rowsOf(r.subagents));
  }

  /** Its chats read whole, a page at a time, by id; null where the first did not come. @returns {Promise<Map<string, any> | null>} */
  async function readWhole() {
    const read = new Map();
    for (let page = 0; page < PAGES_MOST; page++) {
      const c = await call(page ? `${CHATS_PATH}&offset=${page * CHATS_PAGE}` : CHATS_PATH).catch(() => null);
      if (!c && !page) return null;
      if (!c) {
        // The rest as last read: a page a slow way lost takes no chat off the desk.
        for (const [id, s] of chats) if (!read.has(id)) read.set(id, s);
        break;
      }
      const got = rowsOf(c.sessions);
      const had = read.size;
      // One that moved to the top meanwhile comes twice, and is kept once.
      for (const s of got) if (!read.has(String(s.id))) read.set(String(s.id), s);
      // Its end; or a Filament that reads no page past the first, and answers that one again.
      if (got.length < CHATS_PAGE || read.size === had) break;
    }
    return read;
  }

  /**
   * The rows of these chats read again: one its list has no more — archived, or gone — taken off. A Filament from before
   * 0.9.86 reads no ids and answers its newest chats: those rows are taken, and none taken off. False where none came.
   * @param {string[]} ids
   */
  async function readSome(ids) {
    const c = await call(`${CHATS_PATH}&ids=${ids.map(encodeURIComponent).join(",")}`).catch(() => null);
    if (!c) return false;
    const got = rowsOf(c.sessions);
    if (got.every((s) => ids.includes(String(s.id)))) for (const id of ids) chats.delete(id);
    for (const s of got) chats.set(String(s.id), s);
    for (const id of ids) if (!chats.has(id)) unlisted.add(id);
    return true;
  }

  /**
   * Its chats at their pace: all of them each `CHATS_MS`, and between, at each look, the rows of those that moved or that
   * a run names and the list does not hold — one that runs may be listed at any moment, one that ended is asked for once.
   * @param {any[]} runs @param {number} t
   */
  async function readChats(runs, t) {
    const again = [...moved];
    moved.clear();
    if (t - chatsAt >= CHATS_MS) {
      const [read, projects] = await Promise.all([readWhole(), call("/memory/projects").catch(() => null)]);
      if (projects) shelved = new Set(rowsOf(projects.projects).filter((p) => p.archived).map((p) => String(p.id)));
      if (!read) return;
      [chats, chatsAt] = [read, t];
      unlisted.clear();
    } else {
      const named = runs.filter((r) => isTurn(r) && r.meta?.chain && !chats.has(String(r.meta.chain)) && (r.endedAt == null || !unlisted.has(String(r.meta.chain)))).map((r) => String(r.meta.chain));
      const ids = [...new Set([...again, ...named])].slice(0, IDS_MOST);
      if (!ids.length) return;
      if (!(await readSome(ids))) {
        for (const id of again) moved.add(id);
        return;
      }
    }
    recent = deskRecent(deskChats(chats.values(), shelved));
  }

  /**
   * The chats told with where each works, and how its newest turn ended, where it failed or was stopped and the runs list
   * still says so.
   * @param {any[]} runs
   */
  function withLast(runs) {
    const ran = new Set(runs.filter(isTurn).map((r) => String(r.meta?.chain || "")));
    return recent.map((chat) => {
      const c = { ...chat, ...placeWords(chats.get(chat.chain)) };
      const r = ran.has(c.chain) ? stayRow(c.chain, 0, { runs, chats: facts }) : null;
      return r && r.group === "done" && r.fact !== "finished" ? { ...c, last: { fact: r.fact, failed: r.tone === "error", at: r.at } } : c;
    });
  }

  /** One look; null where Filament did not answer. @returns {Promise<Look | null>} */
  async function look() {
    const asked = now();
    const listed = await call("/runs?limit=50").catch(() => null);
    if (!listed) {
      activity = null;
      return null;
    }
    const runs = rowsOf(listed.runs);
    const t = now();
    // The first look, and the first after an outage, learn what is there and tell none of it.
    const quiet = !primed || asked - seenAt > outageMs;
    const follow = runsToFold(runs);
    for (const id of [...folds.keys()]) if (!follow.some((r) => r.id === id)) folds.delete(id);
    const crews = chainsWithThreads(runs);
    for (const c of [...threads.keys()]) if (!crews.includes(c)) [threads.delete(c), threadsAt.delete(c)];
    const due = (/** @type {string} */ chain) => !threads.has(chain) || runs.some((/** @type {any} */ r) => r.kind === "subagent" && r.endedAt == null && String(r.meta?.chain || "") === chain) || t - (threadsAt.get(chain) || 0) >= THREADS_QUIET_MS;
    const [spaceNew] = await Promise.all([readSpace(t), readFlags(t), readChats(runs, t), ...follow.map(readFold), ...crews.filter(due).map(readThreads)]);
    if (desk) readPlaces(t).catch(() => {});
    // Done's chats as the list marks them unread, as the harness's own Now has them: the desk draws every group.
    const unread = new Set([...chats].filter(([, s]) => unreadSaid(s)).map(([chain]) => chain));
    const g = nowRows({ runs, folds, threads, chats: facts, unread, holders: new Map(), now: t });

    // What needs you: each row once for what it waits on; a new question in the same chat is told again.
    const asks = g.needs.filter((r) => r.tone === "asks");
    const was = needing;
    needing = new Set(asks.map((r) => `${r.key}\n${r.fact}`));
    const needsNew = quiet ? [] : asks.filter((r) => !was.has(`${r.key}\n${r.fact}`));

    // Each chat's newest turn: one that ran at the last look and has ended since — after an outage listed for its unread
    // mark, and told of none.
    /** @type {Ended[]} */
    const ended = [];
    const seen = new Set();
    for (const r of runs) {
      const chain = String(r.meta?.chain || "");
      if (!isTurn(r) || !chain || seen.has(chain)) continue;
      seen.add(chain);
      const before = turns.get(chain);
      turns.set(chain, { id: r.id, status: String(r.status) });
      if (!primed || !before || before.id !== r.id || before.status !== "running") continue;
      if (r.status === "running" || r.status === "paused") continue;
      // Its end marks it unread there in a moment — its page, or this app's `markUnread` —: its row is read again at the
      // next look, so the desk's Done has it then, not at the list's next minute (the review of s1a).
      moved.add(chain);
      if (r.status === "stopped" || r.status === "aborted") continue;
      const failed = r.status === "error" || r.status === "failed";
      const ms = Math.max(0, (Number(r.endedAt) || t) - (Number(r.startedAt) || t));
      const f = facts(chain);
      ended.push({ chain, title: f?.title || "a chat", project: f?.project || "", failed, ms, told: !quiet && (failed || ms >= LONG_MS) });
    }
    primed = true;
    seenAt = now();
    activity = Array.isArray(listed.runs) ? { at: t, needs: asks.length, works: g.works.length } : null;
    return { needs: asks.length, works: g.works.length, needsNew, ended, spaceNew: quiet ? [] : /** @type {SpaceNew[]} */ (spaceNew), rows: g, recent: withLast(runs), flags };
  }
  return {
    look,
    activity: () => activity,
    /** A chat's row read again at the next look: a mark changed there that the desk lists it by. @param {string} chain */
    reread: (chain) => void moved.add(chain),
  };
}

/**
 * @typedef {import("./machines.js").Machine} Machine
 * @typedef {import("./machines.js").Route} Route
 * @typedef {{ id: string, name: string, partition: string, status: import("./machines.js").MachineStatus, why: string | null, refused: boolean, needs: number, look: Look | null }} MachineLook
 *   one machine as a tick found it: `look` null where it was not watched this time (no way to it answered as it, or its
 *   Filament did not answer); `refused`: it answers, and refuses this window's sign-in (revoked there, or never paired)
 */

/** How long one call to another machine waits. */
const CALL_MS = 5000;
/** The most chats' marks owed a machine that does not answer: as many as the desk clears at once. */
const OWED_MOST = 50;
/**
 * How long a tick waits on the machines' looks: one not done by then is said at the tick after it lands, so a slow
 * machine — a tunnel, a busy Filament, a way that no longer answers — holds up no other's notes, this computer's
 * included (the review of p3-watch).
 */
export const FLEET_WAIT_MS = 3000;
/** How often a machine reached by a way not its best has all its ways asked again: a better one back is taken. */
export const REPICK_MS = 60_000;

/** The fetch a route is read with: the network's over its pinned certificate alone, any other Node's own. @param {Route} route */
export const routeFetch = (route) => (route.kind === "lan" ? pinnedFetch(String(/** @type {any} */ (route).fingerprint)) : fetch);

/** A device's sign-in, as a machine's Filament sets it (src/http/guards.js `DEVICE_COOKIE`), under either of its names. */
export const SIGN_IN_COOKIE = /^(__Host-)?filament_device$/;
/**
 * @typedef {{ name: string, value: string, expirationDate: number }} SignIn
 *   a device's sign-in as a machine sent it again: its cookie's name, its value as sent, and when it ends (seconds since 1970)
 * @typedef {(partition: string, origin: string, c: SignIn) => Promise<void>} KeepSignIn
 */
/**
 * The sign-in an answer of a machine's sent again (src/http/guards.js `cookieAgain`), out of its Set-Cookie lines: null
 * where none came, or one that ends it (a sign-out's, Max-Age 0). No other cookie of the answer's is read.
 * @param {readonly string[]} lines @param {number} [now] @returns {SignIn | null}
 */
export function signInSent(lines, now = Date.now()) {
  for (const line of lines) {
    const [pair = "", ...attrs] = String(line).split(";");
    const eq = pair.indexOf("=");
    const name = pair.slice(0, Math.max(eq, 0)).trim();
    if (eq < 1 || !SIGN_IN_COOKIE.test(name)) continue;
    const value = pair.slice(eq + 1).trim();
    const age = Number(attrs.map((a) => /^\s*max-age\s*=\s*(\d+)\s*$/i.exec(a)?.[1]).find(Boolean) ?? 0);
    return value && age > 0 ? { name, value, expirationDate: Math.floor(now / 1000) + age } : null;
  }
  return null;
}
/**
 * A sign-in sent again, kept in a machine's partition (`ses`, Electron's session): at the address it answered at, and
 * wherever else the partition holds that same sign-in — the rail gives a pairing the machine's other ways (lib/rail.js) —,
 * so a way taken again later finds it standing. Its name, path and flags as a machine's Filament sets them.
 * @param {{ cookies: { get: (filter: object) => Promise<any[]>, set: (details: object) => Promise<void> } }} ses
 * @param {string} origin @param {SignIn} c
 */
export async function storeSignIn(ses, origin, c) {
  const at = new Map([[`${c.name} ${new URL(origin).hostname}`, { url: origin, name: c.name }]]);
  for (const k of await ses.cookies.get({})) {
    const host = String(k?.domain || "").replace(/^\./, "");
    if (SIGN_IN_COOKIE.test(String(k?.name)) && k.value === c.value && host && !at.has(`${k.name} ${host}`))
      at.set(`${k.name} ${host}`, { url: `${k.secure ? "https" : "http"}://${host}`, name: String(k.name) });
  }
  for (const { url, name } of at.values()) {
    const secure = name.startsWith("__Host-");
    await ses.cookies.set({ url, name, value: c.value, path: "/", secure, httpOnly: true, sameSite: "strict", expirationDate: c.expirationDate }).catch(() => {});
  }
}
/**
 * A machine's answer read for the sign-in it sent again, handed to `keep` for that machine's partition at the address
 * it answered at; nothing waits on its keeping.
 * @param {Response} r @param {string} partition @param {string} origin @param {KeepSignIn} keep @param {number} [now]
 */
export function keepSentSignIn(r, partition, origin, keep, now = Date.now()) {
  const c = signInSent(r.headers?.getSetCookie?.() ?? [], now);
  if (c) void Promise.resolve().then(() => keep(partition, origin, c)).catch(() => {});
}

/** Whether two routes are one way: its kind, its address and its pin. @param {Route} a @param {Route} b */
export const sameRoute = (a, b) => a.kind === b.kind && a.url === b.url && (/** @type {any} */ (a).fingerprint ?? null) === (/** @type {any} */ (b).fingerprint ?? null);

/**
 * Every machine the window keeps beside this computer, watched as this computer is (the owner's remote Filament of 11-06,
 * Part 3): one watch each (`createWatch`), the window open or not, its view shown or not. Its calls go to the best of
 * its ways where that machine's own id answers (`pickRoute`, cookie-less, over the pinned certificate on the network),
 * with the sign-in its partition's session holds — the rail's pairing put it there (`cookieOf`) — over Node's fetch,
 * pinned as the pick was: never through the partition's own network, whose certificate check is the rail's (lib/rail.js
 * `arm`). The way is asked again before each look, so the sign-in goes only where the machine answered as itself just
 * now, and only while the machine still lists it; one that stopped answering is picked anew aside from the tick, and
 * one not its best each `REPICK_MS`, so the home network back after the tailnet is taken again. A tick
 * waits on no machine longer than `FLEET_WAIT_MS`, and one whose look threw — on rows it does not read — did not
 * answer. A machine back after an outage learns what came meanwhile (`OUTAGE_MS`): no flood. One removed — or
 * disconnected (`off`), its ways not even asked — is told of nothing more, nor written to. Nothing here answers, starts or sends but a chat's unread mark (`markUnread`).
 * @param {{ machines: () => Machine[], cookieOf: (partition: string, origin: string) => Promise<string>, keepSignIn?: KeepSignIn, pick?: typeof pickRoute,
 *   fetchOf?: (route: Route) => typeof fetch, revision?: (id: string) => number | null, now?: () => number, wait?: (ms: number) => Promise<unknown> }} o
 *   `machines`: the machines kept, read now; `cookieOf`: the Cookie header the machine's partition sends that origin (""
 *   where it holds none); `keepSignIn`: the sign-in a machine's answer sent again, kept in its partition (`storeSignIn`),
 *   so one in use never runs out though its page is never opened; `wait`: a tick's wait on the looks under way
 */
export function createFleet({ machines, cookieOf, keepSignIn = async () => {}, pick = pickRoute, fetchOf = routeFetch, revision = () => 0, now = Date.now, wait = (ms) => new Promise((r) => void setTimeout(r, ms).unref?.()) }) {
  /**
   * id → the machine as last read, the way it is reached (null: none answered as it yet), its pick on its way, its
   * watch, its state and what it said last, its look under way and one landed that no tick has said yet, how the last
   * call of its look failed (its status; 0: nothing answered), the chats' marks owed it — asked and not yet answered
   * there (chain → unread, each chat's newest) — and their sending under way (`pay`).
   * @typedef {{ machine: Machine, route: Route | null, picking: Promise<void> | null, why: string | null, watch: ReturnType<typeof createWatch>,
   *   watched: import("./machines.js").Watched | null, last: MachineLook | null, looking: Promise<void> | null, landed: MachineLook | null, failed: number | null,
   *   owed: Map<string, boolean>, paying: Promise<void> | null, gap: boolean, activityVersion?: number | null, pickedAt?: number }} Kept
   *   `gap`: its last pick found it on a wire this app does not speak — offline at once, as the window says it;
   *   `pickedAt`: when its ways were last all asked
   * @type {Map<string, Kept>}
   */
  const kept = new Map();
  /** The machines watched: each kept beside this computer but one disconnected, which is as if removed until it is connected again. */
  const watchedNow = () => machines().filter((m) => !m.local && !m.off);

  /**
   * Its admin API at the way picked: its path under /api, the answer read, the sign-in its partition holds; nothing
   * followed elsewhere. A refusal rejects with its status, its body let go — one unread holds its connection until it is
   * collected (the review of p3-watch).
   * @param {Kept} k @param {string} path @param {any} [init]
   */
  const send = async (k, path, init = {}) => {
    const route = k.route;
    if (!route) throw new Error("no way to it answers");
    const origin = new URL(String(route.url)).origin;
    const cookie = await cookieOf(k.machine.partition, origin).catch(() => "");
    const r = await fetchOf(route)(`${origin}/api${path}`, {
      ...init,
      headers: { "x-filament-ui": "1", ...(cookie ? { cookie } : {}), ...(init.body ? { "content-type": "application/json" } : {}) },
      redirect: "manual",
      signal: AbortSignal.timeout(CALL_MS),
    });
    keepSentSignIn(r, k.machine.partition, origin, keepSignIn, now());
    if (!r.ok) {
      void r.body?.cancel().catch(() => {});
      throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
    }
    return r.json();
  };

  /** @param {Machine} m @returns {Kept} */
  const keptOf = (m) => {
    const had = kept.get(m.id);
    if (had) {
      had.machine = m;
      return had;
    }
    /** @type {Kept} */
    const k = /** @type {any} */ ({ machine: m, route: null, picking: null, why: null, watched: null, last: null, looking: null, landed: null, failed: null, owed: new Map(), paying: null, gap: false });
    // Its watch's calls say how the last of them failed, for its look to read; a chat's unread mark says nothing there
    // — a refusal of it, a view-only device's, is no refusal of the look under way (the review of p3-watch).
    k.watch = createWatch({
      call: (path, init) =>
        send(k, path, init).catch((/** @type {any} */ e) => {
          k.failed = Number(e?.status) || 0;
          throw e;
        }),
      now,
      desk: true,
    });
    kept.set(m.id, k);
    return k;
  };

  /**
   * The machine's ways asked, aside from the tick: the best where it answers as itself is the one its calls take. With
   * `better` — its way still answering, a better one sought — only a way better than the one it holds then is taken:
   * none answering, or a worse one, leaves its way and what it said as they are.
   * @param {Kept} k @param {{ better?: boolean }} [o]
   */
  const pickFor = (k, { better = false } = {}) => {
    if (k.picking) return;
    k.pickedAt = now();
    k.picking = pick(k.machine)
      .then(
        (r) => {
          if (kept.get(k.machine.id) !== k) return;
          if (better && k.route && !(r.route && rankOf(r.route) < rankOf(k.route))) return;
          k.route = r.route;
          k.why = r.route ? null : (r.tried.at(-1)?.why ?? null);
          k.gap = !r.route && !!r.update;
        },
        (/** @type {any} */ e) => {
          if (!(better && k.route)) k.why = String(e?.message || e);
        },
      )
      .finally(() => void (k.picking = null));
  };

  /** @param {Kept} k @param {{ answered: boolean, refused?: boolean, look?: Look | null }} o @returns {MachineLook} */
  const said = (k, { answered, refused = false, look = null }) => {
    k.watched = machineWatch(k.watched, { answered, why: k.why, wrong: !answered && k.gap }, now());
    const m = k.machine;
    return (k.last = { id: m.id, name: m.name, partition: m.partition, status: k.watched.status, why: k.watched.why, refused, needs: look ? look.needs : 0, look });
  };
  /** A machine whose look is still under way: as it last stood, with no look. @param {Kept} k @returns {MachineLook} */
  const standing = (k) => {
    const m = k.machine;
    const was = k.last;
    return { id: m.id, name: m.name, partition: m.partition, status: was?.status ?? "reconnecting", why: was ? was.why : k.why, refused: was?.refused ?? false, needs: was?.needs ?? 0, look: null };
  };

  /**
   * Its way asked again, cookie-less, before the sign-in goes there: kept where the machine's own id answers there now,
   * else let go and why said. A way the machine no longer lists is asked nothing: its address may be another's now (the
   * review of p3-watch). One a pick took meanwhile answered as it just now. → the way its calls take, or null.
   * @param {Kept} k @returns {Promise<Route | null>}
   */
  async function verify(k) {
    const listed = k.route;
    if (listed && !k.machine.routes.some((r) => sameRoute(r, listed))) k.route = null;
    const asked = k.route;
    if (!asked) return null;
    const r = await pick({ ...k.machine, routes: [asked] }).catch(() => null);
    if (!r?.route && k.route === asked) {
      k.route = null;
      k.why = r?.tried.at(-1)?.why ?? k.why;
      k.gap = !!r?.update;
    }
    return k.route;
  }

  /** @param {Kept} k @returns {Promise<MachineLook>} */
  async function lookAt(k) {
    const version = revision(k.machine.id);
    const m = k.machine;
    await verify(k);
    const route = k.route;
    if (!route) {
      // Its first look waits for its first pick (the tick waits on it no longer than FLEET_WAIT_MS), so a machine on a wire
      // this app does not speak is said so from the start, which side to update (`gap`); one that answers is looked at
      // from its next look, its way learned.
      const first = !k.pickedAt;
      pickFor(k);
      if (first) await k.picking;
      return said(k, { answered: false });
    }
    // A better way than its own kept (the home network back after the tailnet): its ways asked again, aside, each
    // `REPICK_MS` — its calls take that one once it answers, and keep their own where none better does.
    if (m.routes.some((r) => rankOf(r) < rankOf(route)) && now() - (k.pickedAt || 0) >= REPICK_MS) pickFor(k, { better: true });
    // The marks owed it first, at the way asked just now: its chats are read after them, and say them.
    await pay(k, { checked: true });
    k.failed = null;
    /** @type {Look | null} */
    let look = null;
    let threw = false;
    try {
      look = await k.watch.look();
    } catch {
      // Rows it does not read: no answer this app can tell of.
      threw = true;
    }
    if (look) {
      k.activityVersion = version;
      return said(k, { answered: true, look });
    }
    // It answers as itself and refuses this window's sign-in: revoked there, or never paired.
    const refused = !threw && (k.failed === 401 || k.failed === 403);
    if (!refused) {
      const at = new URL(String(route.url)).origin;
      k.why = threw ? `${at} answered what this app does not read` : `${at} did not answer`;
      k.route = null;
    }
    return said(k, { answered: refused, refused });
  }

  /**
   * A chat's mark owed a machine, until it is answered there (`pay`): the newest for each chat, the oldest let go past
   * `OWED_MOST`. @param {Kept} k @param {string} chain @param {boolean} unread
   */
  const owe = (k, chain, unread) => {
    k.owed.delete(chain);
    k.owed.set(chain, unread);
    for (const c of k.owed.keys()) {
      if (k.owed.size <= OWED_MOST) break;
      k.owed.delete(c);
    }
  };
  /** Whether the machine is still watched as `k`: kept, connected, not removed and kept again since. @param {Kept} k */
  const stillWatched = (k) => kept.get(k.machine.id) === k && watchedNow().some((m) => m.id === k.machine.id);
  /**
   * A chat's mark sent there: → whether it is settled — taken, or refused there (a view-only device's), which is all —,
   * and let go of where no newer one was asked meanwhile; false where its call got no answer, owed still. A mark taken
   * off has the chat's row read again at the next look. @param {Kept} k @param {string} chain @param {boolean} unread
   * @returns {Promise<boolean>}
   */
  const markThere = (k, chain, unread) => {
    const settled = () => {
      if (k.owed.get(chain) === unread) k.owed.delete(chain);
      return true;
    };
    return send(k, `/sessions/${encodeURIComponent(chain)}/settings`, { method: "PATCH", body: JSON.stringify({ patch: { display: { unread } } }) }).then(
      () => (unread || k.watch.reread(chain), settled()),
      (/** @type {any} */ e) => (e?.status ? settled() : false),
    );
  };
  /**
   * What a machine is owed, sent: round by round, each at its way asked again first (`verify`; `checked`, the first
   * round's asked just now by the look that pays it) — the sign-in goes nowhere else —, each chat's newest mark once a
   * round. Marks asked during a round go in the next, so a chat's marks land in the order asked, one at a time; a round
   * one of whose calls got no answer ends it, the rest owed for its next look that answers. One sending a machine,
   * whoever asks it. @param {Kept} k @param {{ checked?: boolean }} [o] @returns {Promise<void>}
   */
  const pay = (k, o) => {
    if (!k.paying) k.paying = paying(k, o);
    return k.paying;
  };
  /** @param {Kept} k @param {{ checked?: boolean }} [o] */
  async function paying(k, { checked = false } = {}) {
    try {
      // `k.paying` stands before any round ends, so none asked meanwhile starts another.
      await Promise.resolve();
      for (let first = true; k.owed.size && stillWatched(k); first = false) {
        if (!(first && checked && k.route) && !(await verify(k))) return;
        if (!stillWatched(k)) return;
        const sent = await Promise.all([...k.owed].map(([chain, unread]) => markThere(k, chain, unread)));
        if (sent.includes(false)) return;
      }
    } finally {
      k.paying = null;
    }
  }

  /**
   * A chat's unread mark there, set or taken off: nothing else. A view-only device's is refused there, and that is all;
   * one removed or disconnected is written nothing. It is owed the machine until it is answered there (`pay`), sent at
   * once where a way to it answers as itself now, else at its next look that answers (the hunt on s1a: Done cleared on
   * the desk for a machine away came back once the page was opened again). → once it is answered, or owed.
   * @param {string} id @param {string} chain @param {boolean} unread @returns {Promise<void>}
   */
  function mark(id, chain, unread) {
    const m = watchedNow().find((x) => x.id === id);
    if (!m) return Promise.resolve();
    const k = keptOf(m);
    owe(k, chain, unread);
    return pay(k);
  }

  return {
    /** @param {Machine} m */
    activity(m) {
      const k = kept.get(m.id);
      return k?.last?.look && k.activityVersion != null && k.activityVersion === revision(m.id) && k.machine.partition === m.partition && k.machine.addedAt === m.addedAt ? k.watch.activity() : null;
    },
    /**
     * How loaded a machine is now (GET /machine/load), asked at the way its looks take, once it answers there as itself:
     * its answer; `old` where its Filament has none to give — it knows no such route, or refuses one it does not say it
     * has —; null where it did not answer.
     * @param {string} id @returns {Promise<{ load: any } | { old: true } | null>}
     */
    async load(id) {
      const k = kept.get(id);
      if (!k || !stillWatched(k)) return null;
      if (!(await verify(k)) || !stillWatched(k)) return null;
      return send(k, "/machine/load").then(
        (load) => ({ load }),
        (/** @type {any} */ e) => (e?.status === 404 || (e?.status === 403 && !k.last?.look?.flags.includes("load")) ? { old: true } : null),
      );
    },
    /**
     * Every machine kept beside this computer looked at once, the tick waiting on none longer than `FLEET_WAIT_MS`: a
     * look landed since the last tick is said, one under way is said as the machine last stood. One removed is forgotten.
     * `only`: those machines alone looked at — their events stream said something moved there (lib/desk.js) —, every
     * other said as it last stood, what landed for it kept for the tick that says it (the review of s1e: one busy machine
     * had every machine looked at each second).
     * @param {{ only?: ReadonlySet<string> | null }} [o] @returns {Promise<MachineLook[]>}
     */
    async look({ only = null } = {}) {
      const list = watchedNow();
      for (const id of [...kept.keys()]) if (!list.some((m) => m.id === id)) kept.delete(id);
      const ks = list.map(keptOf);
      const asked = only ? ks.filter((k) => only.has(k.machine.id)) : ks;
      // A look starts where none is under way and none landed that no tick has said.
      for (const k of asked)
        if (!k.looking && !k.landed)
          k.looking = lookAt(k)
            .then(
              (got) => void (k.landed = got),
              () => void (k.landed = said(k, { answered: false })),
            )
            .finally(() => void (k.looking = null));
      await Promise.race([Promise.all(asked.map((k) => k.looking)), wait(FLEET_WAIT_MS)]);
      // One removed while its look was under way is told of nothing (the review of p3-watch).
      const still = watchedNow();
      return ks
        .filter((k) => kept.get(k.machine.id) === k && still.some((m) => m.id === k.machine.id))
        .map((k) => {
          if (!asked.includes(k)) return standing(k);
          const got = k.landed;
          k.landed = null;
          return got ?? standing(k);
        });
    },
    /**
     * A chat of that machine's marked unread there, as its harness's page marks a turn that ended where no page of it is
     * open: a view-only device's mark is refused there, and that is all. A machine removed since its look is written
     * nothing (the review of p3-watch).
     * @param {string} id @param {string} chain
     */
    markUnread: (id, chain) => mark(id, chain, true),
    /**
     * A chat of that machine's marked seen there, as its own page marks one opened — the desk's Done cleared (the remote
     * desk of 11-22) —, and read again at its next look, so the desk's Done has it no more. @param {string} id @param {string} chain
     */
    markSeen: (id, chain) => mark(id, chain, false),
    /** Chats of that machine's its list moved: the rows of each read again at its next look. @param {string} id @param {readonly string[]} chains */
    reread: (id, chains) => {
      for (const chain of chains) kept.get(id)?.watch.reread(chain);
    },
  };
}
