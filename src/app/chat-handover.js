// @ts-check
// A chat that goes on on another machine (Continue on another machine), where it goes from: its project's files are copied
// there and stay here, and the chat goes, with every thread under it, its memories and all it keeps. One transfer from the
// sheet to the end, by one id for every try, driven from here; the other machine answers its steps (chat-handover-there.js).
//
// While its chats work the files are copied (`copying`), then their work is waited for (`waiting`); at rest they are held
// — read here, written nowhere (`handing`) —, what changed since is sent, and that machine proves it has them. Then, and
// only then, they are given: one word on this machine's disk (services/chat-owner.js), for all of them at once. Up to it
// anything that goes wrong, or the person's Cancel, leaves the chats here as they were; from it on they are never this
// machine's again but by a move back, whatever that machine answers, and it is asked until it says it opened them
// (`given`). No clock decides either. Every state is on the disk before it is acted on, and a start goes on from it.
//
// Where that machine has the project's repository already, the project goes into that one by git (adapters/git/by-git.js):
// into its own folder or beside it, as the person says; what git does not track goes as files all the same.
//
// A chat that came here from that machine goes back to the project it left there, where that stands still
// (project-return.js): what changed here since it came goes alone, by the lists both kept, and what git keeps as commits.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { isAbsolute, join, relative, sep } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathsThere } from "../core/chat-rows.js";
import { shortHash } from "../core/hash.js";
import { MOVE_WIRE, asHeard, commonThere, copyFailure, foldedPath, foldsNames, isTransfer, noRoom, underOf } from "../core/move-wire.js";
import { stateWords } from "../core/running-state.js";
import { IGNORED } from "../core/stays-behind.js";
import { clip } from "../core/text.js";
import { farEnd } from "../services/move/far-side.js";
import { tryRemoveFileSync } from "../files/remove-tree.js";
import { keptFile, openKept } from "../services/move/kept-list.js";
import { FILE, GONE as GONE_FILE } from "../services/move/scan.js";
import { open as unseal, seal } from "../services/config/secrets.js";
import { CHAT_ROOT } from "./chat-handover-there.js";
import { GIT_ROOT } from "./project-return.js";
import { chatFamily } from "./sessions/chat-family.js";

/** The chats' package, in the transfer's own folder. */
const PACKED = "package";
/** How the repositories stood as the chats were given, in that folder. */
const STOOD = "stood.json";
/** How many files of git LFS one step asks about. */
const ASKED_MOST = 5000;
/** How often what goes by git is read again, where a file of it changed as it went. */
const PACKS = 3;
/** How many files changed here the other machine can be told of. */
const KNOWN_MOST = 20_000;
/** How many of the files both machines changed a sheet names; the rest are counted. */
const CLASHES = 500;
/** How often the chats' work is looked at while it is waited for. */
const REST_MS = 1000;
/** How long the other machine may take to answer the sheet. */
const LOOK_MS = 20_000;
/** How long it is asked to let go of a move that was cancelled, before that waits for the next start. */
const LET_GO_MS = 10 * 60_000;
/** The waits before a machine that would not open the chats is asked again by itself, the last one over again. */
const AGAIN_MS = [60_000, 5 * 60_000, 15 * 60_000];
/** How often a move's progress is told, at most. */
const TOLD_MS = 500;
/** How long a sheet nobody pressed is kept. */
const SHEET_MS = 3600_000;
/** How long a chat that was given stays here undeleted while that machine does not say that it opened it. */
const UNOPENED_MS = 30 * 86_400_000;
/** How soon a hold that could not be let go of, its file held by another program, is let go of again. */
const FREE_MS = 5000;
/** Who holds the chats' turns for the moment they are judged at rest in, and held. */
const LOCK = Object.freeze({ window: "handover", client: "the move to another machine" });

/**
 * `look`: the sheet is being read; `asked`: it stands; `copying`, `waiting`, `handing`: under way; `giving`, `given`: the
 * chats are the other machine's, which has not said it opened them; `done`; `failed`, `cancelled`: they stayed.
 * @typedef {"look" | "asked" | "copying" | "waiting" | "handing" | "giving" | "given" | "done" | "failed" | "cancelled"} MoveState
 * @typedef {import("../services/move/far-side.js").Way} Way
 * @typedef {{ code: string, words: string, chat?: string }} Said
 * @typedef {{ role: "here", transfer: string, state: MoveState, at: number, chat: string, to: { id: string, name: string }, ways: Way[], ticket: string, seal: string,
 *   folder: string, take: string[], leave: string[], branch?: string, summary: boolean, n: number, ids: string[], going: Pick<Awaited<ReturnType<typeof import("../adapters/git/move-repo.js").goingWith>>, "roots" | "leave" | "works" | "needs" | "machine"> | null,
 *   line?: boolean, back?: Back | null, way?: Way_, by?: By | null, unplanned?: boolean, shared?: import("../core/move-wire.js").Common | null, sheet: any, print: string, landed?: boolean, digest?: string, left?: string[] | null, error?: { code: string, words: string, files?: any[], more?: number } | null }} Going
 *   `ticket`, `seal`: sealed with this machine's key; `n`: the number of the last step the other machine was asked, each above the
 *   one before it, from the time the first was: so it knows one come late, whatever became of this record since; `print`: what the person says yes to, in one word;
 *   `branch`: the name of a new one the chat's folder goes on on there;
 *   `left`: what could not be put in the project there, null where that is more than was named;
 *   `way`: how the person has the project go; `by`: how it goes by git, null where all of it is copied;
 *   `back`: the project it goes back to; `line`: that machine asked for the chat, and is spoken with over the line it holds
 * What stands there of a project whose chat came from there: the transfer it came by, its folder there, by which of its
 * folders each here goes on (`keys`: this machine's path to the key), what the reading of them is told, and what each
 * working folder there is on (`heads`). Of one that came into a clone here, or goes back into one there: the folders no chat
 * works in (`none`), those of the clone that are not the chat's (`skip`), and the chat's branches by the names they have there
 * (`names`), which go alone.
 * How a project can go: `in` the folder of the clone there, a worktree `beside` that, or a `copy` of its own; "" as the sheet says.
 * @typedef {"in" | "beside" | "copy" | ""} Way_
 * One that goes by git: into which clone and which way, its repository's first commit, its folders, and where the chats work in them.
 * @typedef {{ way: "in" | "beside", clone: import("./project-clone.js").CloneHere, repo: string, trees: import("../adapters/git/by-git.js").WorkTree[], works: string[] }} By
 * @typedef {{ of: string, folder: string, keys: Record<string, string>, take: string[], marks: boolean, heads?: Record<string, string>, none?: string[], skip?: string[], names?: Record<string, string> | null }} Back
 * @typedef {{ t: Going, stop: AbortController | null, ended: Promise<void>, pressed: { print: string, answer: Promise<any> } | null, progress: any, link: { up: boolean, why: string } | null, waits: any[], words: string | null, toldAt: number, late: NodeJS.Timeout | null, asks: number }} Move
 *   `stop`: ends what is under way for it, null where nothing is: one thing at a time; `pressed`: the person's yes, being weighed
 */

/** An answer's refusal, for the admin API: a status, words, and what the page weighs. @param {number} status @param {string} error @param {Record<string, any>} [extra] */
const refusal = (status, error, extra = {}) => Object.assign(new Error(error), { status, extra });
/** What a full drive is said as. @param {string} whose */
const fullWords = (whose) => `${whose} drive is full: make room on it, and try again`;
/** A failure of a write on this machine, a full drive's in words. @param {any} e */
const heard = (e) => (noRoom(e) ? Object.assign(refusal(507, fullWords("this machine's")), { code: "FULL" }) : e);
/** A folder's path as this machine tells two apart. */
const same = foldsNames(process.platform) ? foldedPath : (/** @type {string} */ p) => p;
/** The states a move is under way in. */
const UNDER_WAY = new Set(["copying", "waiting", "handing", "giving", "given"]);
/** Those from which the chats are the other machine's. */
const GIVEN = new Set(["giving", "given", "done"]);

/**
 * @param {{ dataDir: string, copiers: import("../services/move/copiers.js").Copiers, records: ReturnType<typeof import("../services/move/records.js").createMoveRecords<Going>>,
 *   packages: import("./sessions/chat-package.js").ChatPackages, owners: import("../services/chat-owner.js").ChatOwners,
 *   archive: () => import("../services/memory/archive.js").Archive, git: Pick<typeof import("../adapters/git/move-repo.js"), "goingWith" | "stateOf" | "changedIn" | "differs" | "branchFor" | "commitsSince"> & Pick<typeof import("../adapters/git/by-git.js"), "byGit" | "commitsNamed" | "lfsNamed" | "packWork" | "standsAs"> & Pick<typeof import("../adapters/git/repo-back.js"), "gitOf" | "packGit" | "isIn"> & Pick<typeof import("./agent/remote-agents.js"), "repoKeyOf">,
 *   sessions: { leavingOf: (chat: string) => Promise<any>, summaryToLeave: (chat: string, signal: AbortSignal) => Promise<{ made: boolean, words: string | null }>, forgetAgentsOf: (chat: string) => void },
 *   settle: (chat: string) => Promise<void>,
 *   sessionTurns: Pick<import("../services/session-turns.js").SessionTurns, "acquire" | "release">, work: () => import("../core/running-state.js").RunningState,
 *   learning: (chat: string) => boolean, unapplied: (chat: string) => number, flowsOf: (chat: string) => readonly any[], modelAway: (name: string) => string,
 *   ended?: (transfer: string, over: boolean) => void, line: import("../services/move/lines.js").Lines["end"], ticketAt: (o: { machine: string, transfer: string }) => Promise<{ to: { id: string, name: string }, ways: Way[], ticket: string }>,
 *   machine: () => { id: string, name: string }, system: () => string, key: () => Buffer, notYet?: () => string, told?: (move: any) => void, taken?: (chat: string) => void,
 *   now?: () => number, restMs?: number, againMs?: readonly number[], log?: (level: string, line: string) => void }} o
 *   `settle`: what the chat's coding agents spent that no turn showed, booked on its record while it is written here;
 *   `work`: what Filament is at now (work-now.js); `learning`: whether memory reads the chat; `unapplied`: how many of its
 *   sub-agents' changes wait to be applied; `ticketAt`: a ticket for the transfer opened there by the access this
 *   Filament keeps (move-places.js); `notYet`: why the moves are not known, before `start`; `told`: a move that went on, as
 *   the page shows it; `taken`: the person said yes to one of that chat
 */
export function createChatHandover({ dataDir, copiers, records, packages, owners, archive, git, sessions, settle, sessionTurns, work, learning, unapplied, flowsOf, modelAway, line, ticketAt, machine, system, key, notYet = () => "Filament is starting: ask again in a moment", told = () => {}, taken = () => {}, ended = () => {}, now = Date.now, restMs = REST_MS, againMs = AGAIN_MS, log = () => {} }) {
  /** @type {Map<string, Move>} */
  const moves = new Map();
  /** Whether what the disk says of the moves is read: till then none is known to be over. */
  let started = false;
  let stopping = false;

  // What is said of a move -------------------------------------------------------------------------------------------

  /** A move as the page shows it. @param {Move} m */
  const view = ({ t, progress, link, waits, words }) => ({
    transfer: t.transfer, state: t.state, chat: t.chat, chats: t.ids, to: t.to, line: t.line === true, folder: t.sheet?.there?.folder ?? t.folder, at: t.at,
    // Where the chats are, which no failure leaves open: here until they were given, there from then on. `read`: its
    // sheet stands, which a word of it on the events feed leaves out: one that failed since was on its way.
    given: GIVEN.has(t.state), print: t.print, sheet: t.sheet, read: !!t.sheet, progress, link, waits, words, error: t.error ?? null,
  });
  /** @param {Move} m @param {boolean} [atOnce] */
  const tell = (m, atOnce = false) => {
    if (!atOnce && now() - m.toldAt < TOLD_MS) return;
    m.toldAt = now();
    const { sheet: _, ...said } = view(m);
    told(said);
  };
  /** @param {Going} t @returns {Move} */
  const kept = (t) => {
    /** @type {Move} */
    const m = { t, stop: null, ended: Promise.resolve(), pressed: null, progress: null, link: null, waits: [], words: null, toldAt: 0, late: null, asks: 0 };
    moves.set(t.transfer, m);
    return m;
  };
  /** @param {Going} t */
  const keep = (t) => {
    try {
      records.write(t.transfer, t);
    } catch (e) {
      throw heard(e);
    }
  };
  /** A move's next state: on the disk, then told. @param {Move} m @param {MoveState} state @param {Partial<Going>} [more] */
  const set = (m, state, more = {}) => {
    const next = { ...m.t, error: null, ...more, state };
    keep(next);
    stand(m, next);
  };
  /** @param {Move} m @param {Going} next */
  const stand = (m, next) => {
    Object.assign(m.t, next);
    if (next.state !== "waiting") m.waits = [];
    tell(m, true);
  };
  /** How a move ended, said even where the disk takes no word of it: a start then goes on from what it took last. @param {Move} m @param {MoveState} state @param {Partial<Going>} [more] */
  const end = (m, state, more = {}) => {
    try {
      set(m, state, more);
    } catch (/** @type {any} */ e) {
      log("error", `[move] how the move of ${m.t.chat} ended could not be kept (${e?.message || e})`);
      stand(m, { ...m.t, error: null, ...more, state });
    }
  };
  const ready = () => {
    if (!started) throw refusal(503, notYet());
  };
  /** @param {string} transfer */
  const moveOf = (transfer) => {
    ready();
    const m = moves.get(String(transfer));
    if (!m) throw refusal(404, "no such move");
    return m;
  };
  const nameOf = (/** @type {string} */ chat) => `“${String(archive().chainHead(chat)?.title || archive().chainHead(chat)?.preview || "an untitled chat").replace(/\s+/g, " ").trim()}”`;

  // The two ends -----------------------------------------------------------------------------------------------------

  /** One step asked of the other machine, until it is done with it; the same one however often it is asked. @param {Move} m @param {Record<string, any>} what @param {AbortSignal} signal @param {boolean} [again] @returns {Promise<any>} */
  const ask = async (m, what, signal, again = false) => {
    const { t } = m;
    keep({ ...t, n: t.n + 1 });
    const head = { ...what, n: ++t.n };
    const onLink = (/** @type {boolean} */ up, /** @type {string} */ why) => linked(m, up, why);
    const far = t.line ? line({ transfer: t.transfer, signal, onLink }) : farEnd({ ways: t.ways, machine: t.to.id, transfer: t.transfer, ticket: unseal(t.ticket, key()), signal, onLink });
    for (;;) {
      const { head: said } = await far(head).catch(async (e) => {
        // That machine takes this ticket no more, for it was paired anew since: once more with another, where this Filament opens one.
        const { ways, ticket } = e?.code === "TICKET" && !again ? await renewed(m, {}) : {};
        if (!ticket) throw noRoom(e) ? copyFailure(fullWords(`${t.to.name}'s`), "FULL") : e;
        signal.throwIfAborted();
        reached(m, ways, ticket);
        return { head: await ask(m, what, signal, true) };
      });
      if (!said.more) return said;
    }
  };
  /** @param {Move} m @param {boolean} up @param {string} why */
  const linked = (m, up, why) => {
    m.link = up ? null : { up, why };
    tell(m, true);
  };
  /** What a folder is on the wire, for the other machine to judge. @param {Going} t */
  const rootsOf = (t) => (t.going?.roots || []).map(({ key: k, name, kind }) => ({ key: k, name, kind }));
  /** What stayed behind by a word of the person's, or as none of the chats works in it. @param {Going} t */
  const stayed = (t) => [...(t.going?.leave || []).map((l) => (typeof l === "string" ? l : l.path)), ...t.leave];
  /**
   * …by the names the chats' agents are told: what is made again there, what is not, and what git ignores. Where the
   * project stands already, only what the person said to leave is missing there. @param {Going} t @param {"made" | "missed" | "ignored"} as @returns {string[]}
   */
  const behind = (t, as) =>
    (t.sheet?.files?.stays || []).filter((/** @type {any} */ s) => (s.kind === IGNORED ? "ignored" : s.made ? "made" : "missed") === as && (!t.back || s.kind === "left")).map((/** @type {any} */ s) => s.path.slice(s.path.indexOf("/") + 1));
  const packedIn = (/** @type {Going} */ t) => join(copiers.folderOf(t.transfer), PACKED);
  const gitIn = (/** @type {Going} */ t) => join(copiers.folderOf(t.transfer), GIT_ROOT);
  /** A working folder that goes, by its name on the wire. @param {Going} t @param {string} tree */
  const folderOf = (t, tree) => {
    const [k, ...rest] = tree.split("/");
    return join(String(t.going?.roots.find((r) => r.key === k)?.path), ...rest);
  };
  const sealOf = (/** @type {Going} */ t) => Buffer.from(unseal(t.seal, key()), "base64");
  /** The chats packed as they stand now: again, what changed alone is written. @param {Going} t @param {AbortSignal} signal */
  const pack = (t, signal) => packages.pack(t.ids, { out: packedIn(t), seal: sealOf(t), signal });
  /** Whether anything of a folder goes. @param {Going} t @param {string} k */
  const worked = (t, k) => (t.by ? t.by.trees.some((w) => w.key === k && w.work) : !t.going?.roots.some((r) => r.key === k && r.none));
  /** This machine's end of the copy opened on what goes now. @param {Going} t */
  const openCopy = async (t) => {
    const beside = [{ key: CHAT_ROOT, path: packedIn(t), whole: true }, ...(t.back || t.by ? [{ key: GIT_ROOT, path: gitIn(t), whole: true }] : [])];
    for (const r of beside) mkdirSync(r.path, { recursive: true });
    await copiers.open(t.transfer, {
      role: "source",
      what: {
        // What no chat works in stands for the clone there: nothing of it goes.
        roots: [...(t.going?.roots || []).filter((r) => worked(t, r.key)).map(({ key: k, path, whole }) => ({ key: k, path, ...(whole ? { whole } : {}), ...(t.by ? { byGit: true } : {}) })), ...beside],
        take: [...new Set([...(t.back?.take ?? []), ...t.take])], leave: [...(t.going?.leave || []), ...t.leave], works: t.going?.works || [],
        ...(t.back ? { since: { file: keptFile(dataDir, t.back.of), marks: t.back.marks, every: true } } : {}),
      },
    });
  };
  /** The files sent, until both machines hold the same or they keep changing. @param {Move} m @param {AbortSignal} signal */
  const send = (m, signal) =>
    copiers.run(m.t.transfer, m.t.line ? { line: true } : { ways: m.t.ways, machine: m.t.to.id, ticket: unseal(m.t.ticket, key()) }, {
      signal,
      onProgress: (p) => {
        m.progress = p;
        tell(m);
      },
      onLink: (up, why) => linked(m, up, why),
    });

  // Back to where it came from -----------------------------------------------------------------------------------------

  /** The person's waiting for the sheet, on the other machine's word: how long. @template T @param {Move} m @param {AbortSignal} signal @param {(signal: AbortSignal) => Promise<T>} what */
  const soon = async (m, signal, what) => {
    try {
      return await what(AbortSignal.any([signal, AbortSignal.timeout(LOOK_MS)]));
    } catch (/** @type {any} */ e) {
      if (e?.name === "TimeoutError" && !signal.aborted) throw copyFailure(`${m.t.to.name} does not answer`, "AWAY");
      throw e;
    }
  };
  /** What each of its folders there is on, as that machine says it. @param {any} back @returns {Record<string, string>} */
  const headsOf = (back) => Object.fromEntries(Object.entries(back?.heads ?? {}).filter(([, on]) => typeof on === "string").map(([tree, on]) => [tree, clip(on, 260)]));
  /**
   * The project there that this one came from, where it stands still and the person asks for no other folder; null where
   * the chats go otherwise. @param {Move} m @param {Awaited<ReturnType<typeof family>>} f  who goes, with which folders @param {AbortSignal} signal @returns {Promise<Back | null>}
   */
  const returning = async (m, { going: { roots }, works }, signal) => {
    const { back } = await soon(m, signal, (s) => ask(m, { op: "stands", chat: m.t.chat }, s));
    if (!back || !isTransfer(back.of) || (m.t.folder && m.t.folder !== back.folder) || !existsSync(keptFile(dataDir, back.of))) return null;
    const list = openKept(keptFile(dataDir, back.of));
    const { roots: own, none = [], clone, shared, take = [] } = list.facts();
    list.close();
    // A worktree the chat had there that is gone since: it goes by git once more, and gets another.
    if (shared && Object.entries(own).some(([k, path]) => !none.includes(k) && !back.roots[k] && roots.some((r) => same(r.path) === same(path)))) return null;
    const project = same(own.project ?? "");
    if (clone ? !roots.some((r) => same(r.path) === project) : project !== same(roots.find((r) => r.kind === "project")?.path ?? "")) return null;
    const mine = new Set(Object.entries(own).filter(([k]) => !none.includes(k)).map(([, path]) => same(path)));
    const skip = clone ? [clone.folder, clone.main].filter((p) => !Object.values(own).some((o) => same(o) === same(p))) : [];
    const idle = [...skip, ...none.map((k) => own[k])].filter(Boolean);
    // One that has gone to work in the clone's own folder since has that to take along: it goes as any other.
    if (works.some((w) => idle.some((p) => pathsThere([{ was: p, now: p }])(w, null) !== null) && ![...mine].some((p) => pathsThere([{ was: p, now: p }])(w, null) !== null))) return null;
    // Of what git ignores in a clone, what came goes back, which this list names: the rest is this machine's own.
    // Of those that came, the ones that stand there still: another of them goes whole, by a key that list knows nothing of.
    const keys = Object.fromEntries(Object.entries(own).filter(([k]) => back.roots[k]).map(([k, path]) => [same(path), k]));
    return { of: back.of, folder: String(back.folder), keys, take: clone ? take : Array.isArray(back.take) ? back.take.map(String) : [], marks: back.marks === true, heads: headsOf(back), none: none.map((k) => own[k]), skip, names: shared?.names ?? null };
  };
  /**
   * The folders that go by the keys they have there. A bare repository's stays: what it keeps goes as commits.
   * @template {Pick<Awaited<ReturnType<typeof git.goingWith>>, "roots" | "leave" | "works">} T @param {T} g @param {Back | null} back @returns {T}
   */
  const keyed = (g, back) => {
    if (!back) return g;
    const [skip, none] = [back.skip ?? [], back.none ?? []].map((l) => new Set(l.map(same)));
    const over = g.roots.filter((r) => skip.has(same(r.path)));
    g = { ...g, roots: g.roots.filter((r) => !over.includes(r)) };
    const taken = new Set(Object.values(back.keys));
    /** @type {Map<string, string>} */
    const as = new Map();
    for (const r of g.roots) {
      let k = back.keys[same(r.path)] ?? r.key;
      if (!back.keys[same(r.path)]) for (let n = 2; taken.has(k) || k === "project"; n++) k = `${r.key}-${n}`;
      taken.add(k);
      as.set(r.key, k);
    }
    const named = (/** @type {string} */ path) => {
      const cut = path.indexOf("/");
      const k = cut < 0 ? path : path.slice(0, cut);
      return `${as.get(k) ?? k}${cut < 0 ? "" : path.slice(cut)}`;
    };
    return {
      ...g,
      // What the chats' words say of the clone is of the project's own folder there.
      roots: g.roots.filter((r) => !r.whole).map((r) => {
        const k = String(as.get(r.key));
        return { ...r, key: k, ...(k === "project" ? { kind: /** @type {const} */ ("project"), spelled: [...r.spelled, ...over.flatMap((o) => o.spelled)] } : {}), ...(none.has(same(r.path)) ? { none: true } : {}) };
      }),
      leave: g.leave.map((l) => (typeof l === "string" ? named(l) : { ...l, path: named(l.path) })),
      works: g.works.map(named),
    };
  };
  /** What that machine took of the project since, or did not want, told to the reading here. @param {Move} m @param {AbortSignal} signal */
  const knowing = async (m, signal) => {
    for (let after = "", start = true; start || after; start = false) {
      const { rows, next } = await ask(m, { op: "brought", chat: m.t.chat, after }, signal);
      await copiers.call(m.t.transfer, { op: "known", start, rows });
      after = next;
    }
  };
  /** The files that go and were changed there too, by what stands there. @param {Move} m @param {AbortSignal} signal */
  const clashing = async (m, signal) => {
    /** @type {{ path: string, here: any, there: any }[]} */
    const files = [];
    let more = 0;
    for (let after = "", first = true; first || after; first = false) {
      const page = (await copiers.call(m.t.transfer, { op: "rows", after })).head;
      const rows = page.rows.filter((/** @type {any[]} */ [path, kind]) => [FILE, GONE_FILE].includes(kind) && m.t.going?.roots.some((r) => path.startsWith(`${r.key}/`))).map((/** @type {any[]} */ r) => r.slice(0, 4));
      const said = rows.length ? (await ask(m, { op: "clash", chat: m.t.chat, rows }, signal)).files : [];
      const ours = new Map(rows.map((/** @type {any[]} */ [path, kind, size, mtime]) => [path, kind === GONE_FILE ? null : { size, mtime }]));
      for (const f of said) files.length < CLASHES ? void files.push({ path: f.path, here: ours.get(f.path) ?? null, there: f.here }) : void more++;
      after = page.next;
    }
    return { files, more };
  };
  /** What the two have in common of the repository, where that is the chat's branches alone. @param {Going} t */
  const sharedBy = (t) => {
    if (!t.back?.names) return null;
    const { at, git: was = null, shared } = factsOf(keptFile(dataDir, t.back.of));
    return shared ? { ...shared, at, was } : null;
  };
  /** How the clone here stands that the chat worked in the very folder of: only where it does so still is that the chat's again. @param {Going} t */
  const cloneStands = async (t) => {
    const { clone, roots, none = [] } = factsOf(keptFile(dataDir, String(t.back?.of)));
    return clone && !none.includes("project") && same(clone.folder) === same(roots.project) ? { as: await git.standsAs(clone.folder) } : {};
  };
  const treesOf = async (/** @type {Going} */ t) => /** @type {string[]} */ ((await copiers.call(t.transfer, { op: "repositories" })).head.trees);
  /** What git keeps that that machine has not, packed: the folders it was of. @param {Move} m @param {AbortSignal} signal */
  const gitPacked = async (m, signal) => {
    const { t } = m;
    const trees = await treesOf(t);
    const there = await ask(m, { op: "tips", trees }, signal);
    stood(t, { ...(await git.packGit({ trees: Object.fromEntries(trees.map((w) => [w, folderOf(t, w)])), there, at: gitIn(t), signal, shared: sharedBy(t) })), ...(await cloneStands(t)) });
    return trees;
  };
  /** What the clone there lacks of the project, packed as it stands now. @param {Move} m @param {AbortSignal} signal */
  const workPacked = async (m, signal) => {
    const { t } = m;
    const by = /** @type {By} */ (t.by);
    const { why, trees } = await git.byGit({ roots: t.going?.roots ?? [], works: by.works, leave: t.going?.leave ?? [] });
    if (why) throw copyFailure(`the project cannot go by git any more, as ${why}: look at it again`, "CHANGED");
    // Which folder there each goes into was settled by those.
    const own = (/** @type {By["trees"]} */ l) => l.filter((w) => w.work).map((w) => w.key).join();
    if (own(trees) !== own(by.trees)) throw copyFailure("the chats work in another folder than when you looked: look at it again", "CHANGED");
    const work = trees.filter((w) => w.work);
    const large = t.going?.needs.lfs ? await git.lfsNamed(work, signal) : [];
    const { has } = await ask(m, { op: "has", shas: await git.commitsNamed(work) }, signal);
    /** @type {string[]} */
    const held = [];
    for (let i = 0; i < large.length; i += ASKED_MOST) held.push(...(await ask(m, { op: "has", oids: large.slice(i, i + ASKED_MOST) }, signal)).oids);
    t.by = { ...by, trees };
    return (await git.packWork({ trees: work, has, lfs: { any: t.going?.needs.lfs === true, has: held }, at: gitIn(t), signal })).trees;
  };
  /** How the repositories stand as the chats go, kept for what git has there to be joined to it when they come back. @param {Going} t @param {any} g */
  const stood = (t, g) => writeFileSync(join(copiers.folderOf(t.transfer), STOOD), JSON.stringify(g), { flush: true });

  // The sheet ----------------------------------------------------------------------------------------------------------

  /** Who goes and which folders with them, as it stands now, and what keeps them here. @param {string} chat @param {Back | null} [back] */
  const family = async (chat, back = null) => {
    const f = chatFamily(archive(), chat, { flowsOf });
    if (!f) throw refusal(404, "no such session");
    const { needs, machine: git_, blockers, notes, stays, ...goes } = await git.goingWith(f.folders);
    const { roots, leave, works } = keyed(goes, back);
    const gone = f.ids.flatMap((id) => {
      const away = owners.awayOf(id);
      return away?.standing === "given" ? [{ code: "AWAY", chat: id, words: `${nameOf(id)} continues on ${away.to.name} now: move it on from there` }] : [];
    });
    return { ids: f.ids, going: { roots, leave, works, needs, machine: git_ }, works: f.works, stays, notes, blockers: /** @type {Said[]} */ ([...gone, ...f.blockers.map((b) => ({ code: b.code, words: b.text, chat: b.chat })), ...blockers]) };
  };
  /**
   * What the yes says of branches: the one a new one starts from (`on`), and the one the project there is on, that it
   * leaves for the chat's own (`turns`). @param {Going} t @param {Awaited<ReturnType<typeof branchAt>>} own @param {Record<string, string>} [heads]  what each folder there is on
   * @returns {{ on?: string | null, turns?: { from: string, to: string } }}
   */
  const branchesOf = (t, own, heads = {}) => {
    const was = own?.on && heads[own.tree];
    const on = own?.on && (t.back?.names?.[`refs/heads/${own.on}`]?.slice("refs/heads/".length) ?? own.on);
    return { ...(t.branch ? { on: own?.on ?? null } : {}), ...(on && was && was !== on ? { turns: { from: was, to: on } } : {}) };
  };
  /** What the person says yes to: where it goes, who and which folders go, what they chose of it, and what becomes of the branches. @param {Going} t @param {{ ids: string[], going: Going["going"], folder: string, branches: ReturnType<typeof branchesOf> }} f */
  const printOf = (t, f) => shortHash(JSON.stringify([t.to.id, f.folder, f.ids, (f.going?.roots || []).map((r) => [r.key, r.path]), t.take, t.leave, ...(t.back ? [t.back.of] : []), ...(t.by ? [[t.by.way, t.by.clone.folder]] : []), ...(t.branch ? [{ branch: t.branch }] : []), ...(Object.keys(f.branches).length ? [f.branches] : [])]), 16);
  /** The chats' models, by their names there. @param {readonly string[]} ids */
  const modelsOf = (ids) => [...new Set(ids.map((id) => archive().chainSettings(id)?.model?.name || archive().chainHead(id)?.model).filter((n) => typeof n === "string" && n).map((n) => modelAway(String(n))))];
  /** Said with a step that is of the clone there. @param {Going} t @param {{ repo: string, trees: import("../adapters/git/by-git.js").WorkTree[] } | null} [asked]  where which clone it is is asked */
  const gitOn = (t, asked = null) => {
    const { repo, trees } = asked ?? t.by ?? {};
    if (!repo || !trees) return {};
    return { git: { repo, trees: trees.map(({ key: k, work: works, branch, commit }) => ({ key: k, work: works, branch, commit })), ...(t.branch ? { branch: t.branch } : {}), ...(!asked && t.by ? { way: t.by.way, clone: t.by.clone } : {}) } };
  };
  /**
   * The clone of the project that machine has, and which ways the project can go into it: what the sheet offers, and the
   * way it goes (`by`, null for a copy). Null where it has none, or its Filament takes none so.
   * @param {Move} m @param {Awaited<ReturnType<typeof family>>} f @param {AbortSignal} signal
   */
  const waysOf = async (m, f, signal) => {
    const { t } = m;
    const project = f.going.roots.find((r) => r.kind === "project")?.path;
    const repo = project ? await git.repoKeyOf(project) : "";
    if (t.back || !project || !repo) return null;
    const { why, trees } = await git.byGit({ roots: f.going.roots, works: f.works, leave: f.going.leave });
    /** @type {import("./project-clone.js").CloneHere | null | undefined} */
    const clone = (await weighed(m, f, { files: 0, bytes: 0 }, signal, { repo, trees })).clone;
    if (!clone) return null;
    const none = why ? `on ${machine().name}, ${why}` : clone.why;
    const lead = trees.find((w) => w.key === "project" && w.work);
    const no = { in: none || clone.no || (lead && (await git.isIn(project, clone.commit, lead.commit)) ? "" : "it has commits this chat's branch has not"), beside: none };
    const at = trees.find((w) => w.work)?.top;
    // Another folder typed is where a worktree goes.
    const first = !no.in && (!t.folder || same(t.folder) === same(clone.folder)) ? "in" : !no.beside ? "beside" : "copy";
    const way = t.way === "copy" || (t.way && !no[t.way]) ? t.way : first;
    return {
      sheet: { folder: clone.folder, branch: clone.branch.replace(/^refs\/heads\//, ""), way, no, commits: at ? await git.commitsSince(at, clone.commit) : 0 }, bad: clone.bad,
      by: way === "copy" ? null : /** @type {By} */ ({ way, clone, repo, trees, works: f.works }),
    };
  };
  /** What a move takes of the drive there: git writes what it brings beside the clone, and most of it is there where it goes in. @param {Going} t @param {any} size */
  const roomFor = (t, size) => (t.by?.way === "in" ? size.copied : { files: size.files, bytes: size.bytes });
  /** What the other machine says of taking it. @param {Move} m @param {Awaited<ReturnType<typeof family>>} f @param {{ files: number, bytes: number }} size @param {AbortSignal} signal @param {Parameters<typeof gitOn>[1]} [asked] */
  const weighed = async (m, f, { files, bytes }, signal, asked) => {
    const { t } = m;
    const there = asHeard(await soon(m, signal, (s) => ask(m, { op: "look", folder: t.folder, roots: f.going.roots.map(({ key: k, name, kind }) => ({ key: k, name, kind })), files, bytes, needs: f.going.needs, models: modelsOf(f.ids), chats: f.ids, ...gitOn(t, asked), ...backOf(t) }, s)));
    if (there.wire !== MOVE_WIRE) throw copyFailure(`${t.to.name} runs another version of Filament: update the older of the two`, "UPDATE");
    if (there.machine.id !== t.to.id) throw copyFailure(`another machine answers at ${t.to.name}'s address: ${there.machine.name}`, "ANOTHER");
    return there;
  };
  /**
   * Said with a step that is of the project there: the chat that leads those that come back to it, and the moves of
   * theirs this one goes in place of, whose folders there are no other project's. @param {Going} t
   */
  const backOf = (t) => ({ ...(t.back ? { back: t.chat } : {}), replaces: [...moves.values()].filter((o) => o.t !== t && replaced(o, t.ids) && o.t.to.id === t.to.id).map((o) => o.t.transfer) });
  /** Whether a move of these chats came to nothing: another of them takes its place. @param {Move} m @param {readonly string[]} ids */
  const replaced = (m, ids) => ["failed", "cancelled"].includes(m.t.state) && m.t.ids.some((id) => ids.includes(id));

  /** Where the chat itself works. @param {string} chat */
  const workOf = (chat) => {
    const meta = archive().metaOf(chat, ["tree", "cwd"]) || {};
    return String(meta.tree?.worktree || meta.cwd || archive().getProject(String(archive().chainHead(chat)?.project_id ?? ""))?.cwd || "");
  };
  /**
   * The chat's own repository among what goes: its folder on the wire, the branch that is on, and why a new one there takes
   * no such name. Null where it works in none. @param {Going} t @param {string} [name]
   */
  const branchAt = async (t, name) => {
    const at = await git.branchFor(workOf(t.chat), name);
    // The nearest of the folders that go, where one stands in another's.
    const [tree] = ((at && t.going?.roots) || []).map((r) => ({ key: r.key, under: relative(r.path, at?.top ?? "") }))
      .filter((r) => !isAbsolute(r.under) && r.under.split(sep)[0] !== "..").sort((a, b) => a.under.length - b.under.length)
      .map((r) => [r.key, ...r.under.split(sep).filter(Boolean)].join("/"));
    return at && tree ? { tree, on: at.on, bad: at.bad } : null;
  };

  /** What the person is shown before they say yes. @param {Move} m @param {AbortSignal} signal */
  async function looking(m, signal) {
    const { t } = m;
    let f = await family(t.chat);
    t.back = f.going.roots.length ? await returning(m, f, signal) : null;
    if (t.back) f = await family(t.chat, t.back);
    const ways = f.going.roots.length ? await waysOf(m, f, signal) : null;
    Object.assign(t, { ids: f.ids, going: f.going, by: ways?.by ?? null });
    if (!f.going.roots.length) return set(m, "asked", { print: "", sheet: { blockers: f.blockers, notes: f.notes } });
    await openCopy(t);
    if (t.back) await knowing(m, signal);
    const packed = await pack(t, signal);
    for (let head; !(head = (await copiers.call(t.transfer, { op: "scan", pass: `sheet ${t.at}`, measure: true })).head).done; ) {
      signal.throwIfAborted();
      m.progress = { phase: "look", files: head.files, bytes: head.bytes };
      tell(m);
    }
    const size = (await copiers.call(t.transfer, { op: "summary" })).head;
    const there = await weighed(m, f, roomFor(t, size), signal);
    // What that system cannot hold is asked of the list once the system is known.
    const { scanned: _, roots, ...files } = (await copiers.call(t.transfer, { op: "summary", platform: there.platform })).head;
    const no = (/** @type {readonly { path: string, why: string }[]} */ list, /** @type {number} */ more, /** @type {string} */ code, /** @type {string} */ words) => (list.length ? [{ code, words: `${list.length + more === 1 ? "one file" : `${list.length + more} files`} ${words}: ${list.slice(0, 3).map((x) => `${x.path} (${x.why})`).join(", ")}` }] : []);
    const away = Object.keys(there.models).filter((n) => !there.models[n]);
    const waiting = t.ids.filter((id) => unapplied(id) > 0);
    // What the person is told of is the projects' alone: the chat's own package is Filament's.
    const project = f.going.roots.reduce((sum, r) => {
      const { files: n = 0, bytes = 0, copied = { files: 0, bytes: 0 } } = roots[r.key] ?? {};
      return { files: sum.files + n, bytes: sum.bytes + bytes, copied: { files: sum.copied.files + copied.files, bytes: sum.copied.bytes + copied.bytes } };
    }, { files: 0, bytes: 0, copied: { files: 0, bytes: 0 } });
    const own = await branchAt(t, t.branch);
    const branches = branchesOf(t, own, t.back?.heads);
    // `turns`: the folder there goes from the branch it was on to the chat's.
    const back = t.back && { folder: t.back.folder, repositories: (await treesOf(t)).length, ...(branches.turns ? { turns: branches.turns } : {}), ...(await clashing(m, signal)) };
    // A new branch is that machine's to make, in a copy: never where the chat goes back into the project it left.
    const branch = own && !t.back && there.branches === true ? { on: own.on, name: t.branch ?? "" } : null;
    const noBranch = !t.branch ? "" : branch ? own?.bad || (t.by && ways?.bad ? `on ${t.to.name}, ${ways.bad}` : "") : t.back ? `the chat goes back into the project it left, on the branch it has now: it takes no new one` : own ? `${t.to.name} runs an older Filament, which makes no new branch` : "the chat works in no git repository with a commit: there is nothing to make a branch of";
    m.progress = null;
    set(m, "asked", {
      print: printOf(t, { ids: f.ids, going: f.going, folder: there.folder, branches }),
      sheet: {
        files, project, there, back, branch, clone: ways?.sheet ?? null, chats: packed.chats, counts: packed.counts, servers: packed.servers, standing: packed.stays,
        // The folders that go beside the project's own: a thread's worktree, another project a thread works in.
        beside: f.going.roots.filter((r) => r.kind !== "project").map((r) => r.name),
        worktrees: f.stays, leaving: await sessions.leavingOf(t.chat),
        // The chat's own; null where it has none, and goes by that machine's settings.
        mode: /** @type {any} */ (archive().chainSettings(t.chat))?.loop?.permissions ?? null,
        blockers: [...f.blockers, ...there.blockers, ...(noBranch ? [{ code: "BRANCH", words: noBranch }] : []), ...no(files.troubles, files.troublesMore, "UNREAD", "cannot be read here"), ...no(files.names, files.namesMore, "NAMES", `cannot stand on ${t.to.name}`)],
        notes: [
          ...f.notes, ...there.notes,
          ...away.map((n) => ({ code: "MODEL", words: `${n} does not answer on ${t.to.name}: pick another model there` })),
          ...waiting.map((id) => ({ code: "UNAPPLIED", chat: id, words: `changes ${nameOf(id)}'s sub-agents made wait to be applied: they stay here, where their copies are` })),
          ...(packed.unread ? [{ code: "UNREAD", words: `${packed.unread} of the chats' messages cannot be read here either, and go as they are` }] : []),
        ],
      },
    });
  }

  // On its way ---------------------------------------------------------------------------------------------------------

  /** What each of the chats is at, or waits for the person with. @param {readonly string[]} ids @param {{ held?: boolean }} [o]  `held`: this move holds their turns */
  const atWork = (ids, { held = false } = {}) => {
    const { holds, waits } = work();
    return ids.flatMap((chat) => {
      const its = {
        holds: [
          ...holds.filter((h) => h.chat === chat && !(held && h.kind === "turn")),
          ...(learning(chat) ? [{ kind: /** @type {const} */ ("job"), chat, since: null }] : []),
          ...(archive().metaOf(chat, ["threadStart"])?.threadStart ? [{ kind: /** @type {const} */ ("start"), chat, since: null }] : []),
        ],
        waits: waits.filter((w) => w.chat === chat),
      };
      return its.holds.length || its.waits.length ? [{ chat, asks: !its.holds.length, words: `${nameOf(chat)}: ${stateWords(its)}` }] : [];
    });
  };
  /** Waits until none of them is at anything, naming which are. @param {Move} m @param {AbortSignal} signal */
  const rested = async (m, signal) => {
    for (;;) {
      signal.throwIfAborted();
      const at = atWork(m.t.ids);
      if (!at.length) return;
      if (JSON.stringify(at) !== JSON.stringify(m.waits)) {
        if (m.t.state !== "waiting") set(m, "waiting");
        m.waits = at;
        tell(m, true);
      }
      await sleep(restMs, undefined, { signal });
    }
  };
  /**
   * The chats held for that machine, at rest: from here they are read alone. False where one began something, or there
   * is one more of them, to be waited for again. @param {Move} m
   */
  const hold = async (m) => {
    const { t } = m;
    const a = archive();
    if (atWork(t.ids).length) return false;
    /** @type {{ key: string, token: string }[]} */
    const locks = [];
    try {
      for (const id of t.ids) {
        const k = String(a.chainHead(id)?.key);
        const got = sessionTurns.acquire(k, LOCK);
        if (!got.ok) return false;
        locks.push({ key: k, token: String(got.token) });
      }
      const f = await family(t.chat, t.back);
      if (f.blockers.length) throw copyFailure(f.blockers[0].words, f.blockers[0].code);
      const known = new Map((t.going?.roots || []).map((r) => [r.key, r.path]));
      if (f.going.roots.some((r) => known.get(r.key) !== r.path)) throw copyFailure("the chats work in another folder than when you looked: look at it again", "CHANGED");
      const same = f.ids.join() === t.ids.join();
      Object.assign(t, { ids: f.ids, going: f.going, ...(t.by ? { by: { ...t.by, works: f.works } } : {}) });
      if (!same) return false;
      await Promise.all(t.ids.map(settle));
      if (atWork(t.ids, { held: true }).length) return false;
      // From this look on nothing is waited for till they are held: one more thread is of them, or is refused.
      if (chatFamily(archive(), t.chat, { flowsOf })?.ids.join() !== t.ids.join()) return false;
      set(m, "handing");
      owners.hold({ transfer: t.transfer, chats: t.ids, to: t.to });
      return true;
    } finally {
      for (const l of locks) sessionTurns.release(l.key, l.token);
    }
  };

  /** All that is left sent, and proven there. @param {Move} m @param {AbortSignal} signal */
  async function proven(m, signal) {
    const { t } = m;
    const from = machine();
    /** What git read otherwise there the last time. @type {Awaited<ReturnType<typeof compared>>} */
    let last = null;
    /** Of each folder it was, the files git here finds changed. @type {Record<string, string[]>} */
    let known = {};
    const unlike = (/** @type {string} */ words) => copyFailure(`git does not read the project on ${t.to.name} as it does here: ${words}`, "GIT_DIFFERS");
    for (let packs = 1; ; ) {
      const packed = await pack(t, signal);
      const works = t.by ? JSON.stringify(await workPacked(m, signal)) : "";
      const trees = t.back ? await gitPacked(m, signal) : [];
      await openCopy(t);
      const copied = await send(m, signal);
      if (!copied.settled) throw copyFailure(`${copied.moving.length === 1 ? "a file keeps" : "files keep"} changing: close the program that writes ${copied.moving.length === 1 ? "it" : "them"}`, "MOVING", copied.moving.map((path) => ({ path, why: "changed as it was read" })));
      // A repository made as this was packed: once more, with it.
      if (t.back && (await treesOf(t)).join("\n") !== trees.join("\n")) continue;
      set(m, t.state, { digest: packed.digest });
      // As it stands now: the chat's agent may have made that very branch since, and goes on on it.
      // Once the chats are given nothing is to be looked at again: they go on without it, and why is told there.
      const own = t.branch ? await branchAt(t, t.branch) : null;
      const no = own?.bad && own.on !== t.branch ? own.bad : "";
      if (no && !GIVEN.has(t.state)) throw copyFailure(`${no}, made since you looked: look at it again`, "CHANGED");
      const ready = await ask(m, {
        op: "ready", digest: packed.digest, seal: sealOf(t).toString("base64"), epoch: owners.get(t.transfer)?.epoch, stays: stayed(t), machine: t.going?.machine, known, ...gitOn(t),
        roots: (t.going?.roots || []).map((r) => ({ key: r.key, was: r.spelled })),
        went: {
          at: now(), from: { name: from.name, system: system() }, to: { name: t.to.name, system: t.sheet?.there?.system || "" },
          left: behind(t, "made"), held: behind(t, "missed"), ignored: behind(t, "ignored"),
        },
        ...(own && (no || !own.bad) ? { branch: { tree: own.tree, name: t.branch, ...(no ? { not: no } : {}) } } : {}),
      }, signal);
      if (ready.digest !== packed.digest) throw copyFailure(`${t.to.name} did not take the chat in as it was sent`, "DIFFERS");
      if (t.by) {
        placed(m, ready.folder, ready.clone?.by?.project);
        // A program of the person's may have written here as it went: that goes too.
        if (JSON.stringify(await workPacked(m, signal)) !== works) {
          if (packs++ < PACKS) continue;
          throw copyFailure("files of the project keep changing: close the program that writes them", "MOVING");
        }
        stood(t, await git.gitOf(Object.fromEntries(t.by.trees.filter((w) => w.work).map((w) => [w.key, w.top])), { signal }));
        return signal.throwIfAborted();
      }
      if (t.back) return signal.throwIfAborted(); // joined to what stands there, it need not read as it does here
      const differ = await compared(t, ready.states, signal);
      // Git there knows the files as here by now, as far as it can: each came whole, and those it lists otherwise all the same are told there.
      const told = !!differ?.files && ready.knows === true && differ.same === last?.same;
      if (told) log("info", `[move] a chat goes on though git lists other files as changed on ${t.to.name}: ${differ.words}`);
      if (!differ || told) {
        stood(t, await git.gitOf(Object.fromEntries(Object.keys(ready.states).map((w) => [w, folderOf(t, w)])), { signal }));
        return signal.throwIfAborted();
      }
      // A program of the person's may have written here since it was read: once more, and what differs still is no such thing.
      if (differ.files && ready.knows === true) {
        known = Object.fromEntries(await Promise.all(Object.keys(ready.states).map(async (w) => [w, await git.changedIn(folderOf(t, w), signal)])));
        if (Object.values(known).flat().length > KNOWN_MOST) throw unlike(differ.words);
      } else if (differ.words === last?.words) {
        if (differ.files) throw copyFailure(`git on ${t.to.name} takes other files for changed than here, which the Filament there is too old to put right: update it there, and try again`, "UPDATE");
        throw unlike(differ.words);
      }
      last = differ;
      await landed(m, signal);
    }
  }
  /** Where that machine puts the project, which it says once all of it is there and as it opens the chats: the clone's own folder may have been worked in since the person looked. @param {Move} m @param {any} folder @param {any} by  how it says it stands there */
  const placed = (m, folder, by) => {
    const { t } = m;
    const way = by === "beside" ? "beside" : t.by?.way;
    if (!t.sheet?.there || folder === t.sheet.there.folder) return;
    set(m, t.state, { by: /** @type {By} */ ({ ...t.by, way }), sheet: { ...t.sheet, there: { ...t.sheet.there, folder: String(folder) }, clone: { ...t.sheet.clone, way } } });
  };
  /**
   * What git reads otherwise on the other machine; null where it reads each working folder the same on both. `files`: only
   * which of its files are changed; `same`: one for the very same difference, where its words name but a few files.
   * @param {Going} t @param {Record<string, any>} states @param {AbortSignal} signal @returns {Promise<{ words: string, same: string, files: boolean } | null>}
   */
  const compared = async (t, states, signal) => {
    if (t.going?.needs.git && !Object.keys(states).length) return { words: "it finds no repository there", same: "", files: false };
    /** @type {{ words: string, same: string, files: boolean }[]} */
    const all = [];
    for (const [tree, there] of Object.entries(states)) {
      const folder = folderOf(t, tree);
      const here = await git.stateOf(folder, { without: underOf(tree, stayed(t)), signal });
      const words = git.differs(here, there);
      if (words) all.push({ words: `${folder}: ${words}`, same: JSON.stringify([tree, here, there]), files: !git.differs({ ...here, changed: there.changed }, there) });
    }
    return all.find((d) => !d.files) ?? (all.length ? { words: all[0].words, same: all.map((d) => d.same).join("\n"), files: true } : null);
  };
  /**
   * The decision, for all of them. Its intent is on the disk first: where the owner's record is lost after it, the chats
   * are the other machine's all the same, never written on both. @param {Move} m
   */
  const give = (m) => {
    // What was proven there is what is held here: nothing was written in them since.
    if (owners.get(m.t.transfer)?.standing !== "held") throw copyFailure("the chats were not held for this move any more", "FREED");
    set(m, "giving");
    given(m.t);
    set(m, "given");
  };
  /** @param {Going} t */
  const given = (t) => {
    owners.hold({ transfer: t.transfer, chats: t.ids, to: t.to });
    owners.give(t.transfer);
  };
  /**
   * Where a project that was to go into a clone there goes once that is asked of the chats given already: beside one, else
   * as a copy, for no other folder of the person's was in what they said yes to. What is there of it now is looked at anew.
   * @param {Move} m @param {AbortSignal} signal
   */
  const planned = async (m, signal) => {
    const { t } = m;
    const f = await family(t.chat);
    // Said first, so a stop meanwhile has it planned again.
    set(m, t.state, { folder: "", way: "beside", by: null, unplanned: true });
    const ways = await waysOf(m, f, signal);
    t.by = ways?.by ?? null;
    // Its folders are those that were given; what stays here of them may be more by now.
    if (t.going) t.going = { ...t.going, leave: f.going.leave };
    await openCopy(t);
    const pass = `planned ${now()}`;
    for (let head; !(head = (await copiers.call(t.transfer, { op: "scan", pass })).head).done; ) signal.throwIfAborted();
    const there = await weighed(m, f, roomFor(t, (await copiers.call(t.transfer, { op: "summary" })).head), signal);
    const [no] = there.blockers.filter((/** @type {any} */ b) => b.code !== "THERE");
    if (no) throw copyFailure(no.words, no.code);
    set(m, t.state, { by: t.by, going: t.going, unplanned: false, sheet: { ...t.sheet, there: { ...t.sheet?.there, folder: there.folder }, clone: ways?.sheet ?? null } });
  };
  /** The other machine asked to open what it was given, and what this one kept for the move let go of. @param {Move} m @param {AbortSignal} signal */
  async function opened(m, signal) {
    const { t } = m;
    given(t);
    if (t.state !== "given") set(m, "given");
    const open = async () => {
      const out = await ask(m, { op: "open", digest: t.digest }, signal);
      if (out.open !== true) throw copyFailure(`${t.to.name} did not say that it opened the chat`, "BAD");
      return out;
    };
    /** @type {any} */
    let there;
    try {
      there = await open();
    } catch (/** @type {any} */ e) {
      if (e?.code !== "GONE") throw e;
      // Deleted here meanwhile, there is nothing to send again.
      if (!archive().hasChain(t.chat)) {
        set(m, "done", { left: null });
        return void ((await cleared(t)) && moves.delete(t.transfer));
      }
      // What came there went before it was opened. The chats stand here as they were given: all of it goes once more.
      log("warn", `[move] what ${t.to.name} was given is not there any more: it is sent again`);
      if (t.by || t.unplanned) await planned(m, signal);
      await landed(m, signal);
      if (t.back) {
        await openCopy(t);
        await knowing(m, signal);
      }
      await proven(m, signal);
      there = await open();
    }
    if (t.by && there.stands) placed(m, there.stands.folder, there.stands.way);
    log("info", `[move] ${t.ids.length === 1 ? "a chat" : `a chat and ${t.ids.length - 1} of its threads`} continues on ${t.to.name}`);
    const left = there.left === null ? null : Array.isArray(there.left) ? there.left.map(String) : [];
    // Kept before it is said to be over: from then on the person may have it back, or what changed there.
    const shared = commonThere(there.shared);
    await listed({ ...t, left, shared });
    set(m, "done", { left, shared });
    await finished(m);
  }
  /** What a list says of the project it is of. @param {string} file */
  const factsOf = (file) => {
    const list = openKept(file);
    try {
      return list.facts();
    } finally {
      list.close();
    }
  };
  /** What the project was as it went kept, for what changes there to be brought back by. @param {Going} t */
  const listed = async (t) => {
    const to = keptFile(dataDir, t.transfer);
    if (existsSync(to) || !t.going?.roots.length) return;
    if (t.left === null) return log("warn", `[move] more of the project than a list names could not be put on ${t.to.name}: the next move there copies all of it`);
    const over = t.back ? keptFile(dataDir, t.back.of) : "";
    try {
      const file = join(copiers.folderOf(t.transfer), STOOD);
      /** @type {{ as?: any } & Partial<import("../adapters/git/repo-back.js").Git>} */
      const { as = null, ...g } = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
      const { clone = null } = over ? factsOf(over) : {};
      await copiers.call(t.transfer, {
        op: "keep", to, without: t.left ?? [], ...(over ? { over } : {}),
        facts: {
          roots: Object.fromEntries(t.going.roots.filter((r) => !r.whole).map((r) => [r.key, r.path])), none: t.going.roots.filter((r) => !worked(t, r.key)).map((r) => r.key), ...(clone ? { clone } : {}), ...(as ? { stood: as } : {}), ...(t.shared ? { shared: t.shared } : {}), other: t.to, at: now(), take: [...new Set([...(t.back?.take ?? []), ...t.take])], works: t.going.works,
          heads: Object.fromEntries(Object.entries(g.trees ?? {}).map(([w, s]) => [w, s.commit])), git: g.trees ? g : null,
          // Windows keeps no such marks: between it and another system they say nothing.
          marks: process.platform !== "win32" && t.sheet?.there?.platform !== "win32",
        },
      });
    } catch (/** @type {any} */ e) {
      log("error", `[move] what the project was as it went to ${t.to.name} could not be kept: what changes there cannot be brought back by it (${e?.message || e})`);
    }
  };
  /** @param {Move} m */
  const finished = async ({ t }) => {
    await listed(t);
    for (const id of t.ids)
      try {
        sessions.forgetAgentsOf(id);
      } catch (/** @type {any} */ e) {
        log("warn", `[move] ${id}'s coding agents' sessions here could not be let go of (${e?.message || e})`);
      }
    // The list it came by is of a move that is over, where every chat of it went on.
    if ((await cleared(t)) && t.back && !owners.stands(t.back.of)) tryRemoveFileSync(keptFile(dataDir, t.back.of));
  };
  /** What is kept of a move that is over goes: where a program holds it, as Filament starts again. @param {Going} t @returns {Promise<boolean>} */
  const cleared = (t) =>
    copiers.drop(t.transfer).then(
      () => true,
      (/** @type {any} */ e) => (log("info", `[move] what was kept of a move that is over goes at the next start (${e?.message || e})`), false),
    );
  /** The folders there made ready to take the copy. @param {Move} m @param {AbortSignal} signal */
  const landed = async (m, signal) => {
    const { t } = m;
    if (!t.landed) set(m, t.state, { landed: true }); // from here on there is something there to let go of
    const project = t.going?.roots.find((r) => r.kind === "project")?.path;
    const { replaced: gone = [] } = await ask(m, { op: "land", folder: t.sheet.there.folder, roots: rootsOf(t), ...(project && !t.back ? { repo: await git.repoKeyOf(project) } : {}), ...roomFor(t, t.sheet.files), ...gitOn(t), ...backOf(t) }, signal);
    for (const o of [...moves.values()]) {
      if (o === m || !replaced(o, t.ids)) continue;
      const over = gone.includes(o.t.transfer);
      if (!over && o.t.state !== "failed") continue; // it is asked again to let go of it, there
      void (over ? forgotten(o) : cancelled(o)).catch((/** @type {any} */ e) => log("info", `[move] a move that failed before could not be let go of (${e?.message || e})`));
    }
  };
  /** A move that came to nothing, of which nothing is left there: what this machine keeps of it goes too. @param {Move} m */
  const forgotten = (m) =>
    instead(m, () => ["failed", "cancelled"].includes(m.t.state), () => {
      free(m);
      end(m, "cancelled", { error: null });
      under(m, async () => void ((await cleared(m.t)) && moves.delete(m.t.transfer)));
    });

  /** A move from wherever it stands to its end. @param {Move} m @param {AbortSignal} signal */
  async function drive(m, signal) {
    const { t } = m;
    if (GIVEN.has(t.state) || owners.get(t.transfer)?.standing === "given") return opened(m, signal);
    owners.free(t.transfer); // what a stop, or a failure, left held
    set(m, "copying");
    await landed(m, signal);
    await pack(t, signal);
    if (t.by) await workPacked(m, signal);
    await openCopy(t);
    if (t.back) await knowing(m, signal);
    await send(m, signal);
    for (;;) {
      await rested(m, signal);
      if (t.summary) {
        // Written once, by the one session only this machine has; at work meanwhile as any compaction is.
        set(m, "waiting", { summary: false });
        m.words = (await sessions.summaryToLeave(t.chat, signal)).words;
      } else if (await hold(m)) break;
      else await sleep(restMs, undefined, { signal });
    }
    await proven(m, signal);
    give(m);
    await opened(m, signal);
  }

  /** What is done for a move, one thing at a time; how it ends otherwise than well is said on it. @param {Move} m @param {(m: Move, signal: AbortSignal) => Promise<any>} what */
  const under = (m, what) => {
    if (stopping) return;
    if (m.stop) throw new Error("a move is driven by one at a time");
    if (m.late) clearTimeout(m.late);
    const stop = new AbortController();
    Object.assign(m, { stop, link: null, late: null });
    m.ended = what(m, stop.signal)
      .catch((/** @type {any} */ e) => {
        if (e?.code !== "OPEN" || GIVEN.has(m.t.state) || stop.signal.aborted) throw e;
        // It opened them for this very transfer: they were given, whatever became of this machine's word on it.
        log("error", `[move] ${m.t.to.name} has the chat of a move this machine did not know it had given: it is that machine's`);
        set(m, "giving");
        return opened(m, stop.signal);
      })
      .then(() => void (m.asks = 0))
      .catch((/** @type {any} */ e) => {
        // Filament stops, and a start goes on from here; or the person said something else, which is done next.
        if (stopping || stop.signal.aborted) return;
        failed(m, e);
      })
      .finally(() => {
        m.stop = null;
        if (!stopping && !UNDER_WAY.has(m.t.state) && !["look", "asked"].includes(m.t.state)) ended(m.t.transfer, m.t.state !== "failed");
      });
  };
  /**
   * What is under way for a move stopped, and what another began as it stopped; then `next` in the same breath, so no two
   * ever drive it. `may` is asked before anything is stopped, and again after: it throws where the move stands so that
   * `next` is not to be done, and says false where it is done already. What was stopped for nothing goes on.
   * @param {Move} m @param {() => boolean | void} may @param {() => void} next
   */
  const instead = async (m, may, next) => {
    try {
      for (;;) {
        // What it waited for was its end: nothing of it is kept to go on with.
        if (moves.get(m.t.transfer) !== m) throw refusal(404, "no such move");
        if (may() === false) return view(m);
        if (!m.stop) break;
        m.stop.abort(copyFailure("the move was stopped", "STOPPED"));
        await m.ended;
      }
    } catch (e) {
      if (!m.stop && !m.late && UNDER_WAY.has(m.t.state)) under(m, drive);
      throw e;
    }
    if (m.late) clearTimeout(m.late);
    m.late = null;
    next();
    return view(m);
  };
  /** That machine's ways and the ticket it takes, where there are new ones: the one it took goes to no address but its own. @param {Move} m @param {Way[]} [ways] @param {string} [ticket] */
  const reached = (m, ways, ticket) => {
    if (!ticket) return;
    if (ways?.length) m.t.ways = ways;
    m.t.ticket = seal(ticket, key());
  };
  /** The ways and the ticket given, else new ones this Filament opens; none where it cannot, and those it has are tried. @param {Move} m @param {{ ways?: Way[], ticket?: string }} o */
  const renewed = (m, o) => (o.ticket || m.t.line ? Promise.resolve(o) : ticketAt({ machine: m.t.to.id, transfer: m.t.transfer }).catch(() => /** @type {{ ways?: Way[], ticket?: string }} */ ({})));
  /** The chats of a move that ended before they were given are written here again. @param {Move} m */
  const free = (m) => {
    try {
      owners.free(m.t.transfer);
    } catch (/** @type {any} */ e) {
      log("warn", `[move] the chats of a move that ended are held here a moment longer: a program holds their record (${e?.message || e})`);
      setTimeout(() => !stopping && !UNDER_WAY.has(m.t.state) && free(m), FREE_MS).unref();
    }
  };
  /** @param {Move} m @param {any} why */
  const failed = (m, why) => {
    const { t } = m;
    const e = heard(why);
    const error = { code: String(e?.code || "FAILED"), words: String(e?.message || e), ...(e?.files?.length ? { files: e.files, more: e.more || 0 } : {}) };
    m.progress = null;
    // Given, they are that machine's: it is asked again, by itself and as the person says.
    if (GIVEN.has(t.state) || owners.get(t.transfer)?.standing === "given") {
      m.late = setTimeout(() => m.stop || under(m, opened), againMs[Math.min(m.asks++, againMs.length - 1)]);
      m.late.unref?.();
      end(m, "given", { error });
      return log("warn", `[move] ${t.to.name} has not opened the chat it was given yet: ${error.words}`);
    }
    free(m);
    end(m, "failed", { error });
    log("warn", `[move] a chat stayed here, where it was: ${error.words}`);
  };
  /** What came there of a move that is cancelled taken away again, and what is kept of it here. @param {Move} m @param {AbortSignal} signal */
  async function letGo(m, signal) {
    const { t } = m;
    try {
      await ask(m, { op: "cancel" }, AbortSignal.any([signal, AbortSignal.timeout(t.landed ? LET_GO_MS : LOOK_MS)]));
    } catch (/** @type {any} */ e) {
      signal.throwIfAborted();
      if (e?.code === "OPEN") throw e;
      // It was never asked to make room for any of it; else what came there is said, for it is that machine's disk it fills.
      if (t.landed) {
        const words = `the move was cancelled, and what came to ${t.to.name} could not be taken away yet: it waits there beside ${t.sheet?.there?.folder || "the folder you chose"}`;
        log("info", `[move] ${words} (${e?.message || e})`);
        return end(m, "cancelled", { error: { code: String(e?.code || "AWAY"), words } });
      }
    }
    if (await cleared(t)) moves.delete(t.transfer);
  }
  /** The move one of these chats is under way in. @param {readonly string[]} ids @param {string} but */
  const withThem = (ids, but) => [...moves.values()].find((m) => m.t.transfer !== but && UNDER_WAY.has(m.t.state) && m.t.ids.some((id) => ids.includes(id)));
  /** @param {Move} m @param {readonly string[]} ids */
  const noOther = (m, ids) => {
    const other = withThem(ids, m.t.transfer);
    if (other) throw refusal(409, `${nameOf(other.t.chat)} is on its way to ${other.t.to.name} already`, { transfer: other.t.transfer });
  };

  /** The person's yes weighed against how it all stands now, then done. @param {Move} m @param {string} print @param {boolean} summary */
  async function pressed(m, print, summary) {
    const { t } = m;
    const changed = () => refusal(409, "that is not what stands on this sheet now: look at it again", { changed: true });
    if (UNDER_WAY.has(t.state) || t.state === "done") return view(m);
    if (t.state !== "asked" || !print || print !== t.print) throw changed();
    // Looked at anew, cancelled or let go of meanwhile, this yes was to a sheet that is no more.
    const stands = () => moves.get(t.transfer) === m && t.state === "asked" && t.print === print && !m.stop;
    const f = await family(t.chat, t.back);
    if (!stands()) throw changed();
    // Which clone it goes into and how is asked as well: that folder may have been worked in since.
    const { there, by } = await (async () => {
      const { signal } = new AbortController();
      const ways = t.by ? await waysOf(m, f, signal) : null;
      return { by: t.by && (ways?.by ?? null), there: await weighed(m, f, roomFor(t, t.sheet.files), signal) };
    })().catch((e) => {
      throw stands() ? e : changed();
    });
    // Where it goes back into its project, what that one is on is asked as well: the person was told what it leaves.
    const still = t.back ? await soon(m, AbortSignal.timeout(LOOK_MS), (s) => ask(m, { op: "stands", chat: t.chat }, s)).catch((e) => {
      throw stands() ? e : changed();
    }) : null;
    const own = await branchAt(t, t.branch);
    if (!stands()) throw changed();
    if (printOf({ ...t, by }, { ...f, folder: there.folder, branches: branchesOf(t, own, headsOf(still?.back)) }) !== print) {
      set(m, "look", { at: now() });
      under(m, looking);
      throw refusal(409, "what would go changed since you looked: look at it again", { changed: true });
    }
    const no = [...f.blockers, ...there.blockers, ...t.sheet.blockers][0];
    if (no) throw refusal(409, no.words, { code: no.code });
    noOther(m, f.ids);
    taken(t.chat);
    set(m, "copying", { summary: summary && !!t.sheet.leaving?.summary, at: now() });
    under(m, drive);
    return view(m);
  }
  /** A move taken back (`cancel`). @param {Move} m @param {{ ways?: Way[], ticket?: string }} [o] */
  async function cancelled(m, o = {}) {
    const { ways, ticket } = m.t.state === "cancelled" ? await renewed(m, o) : o;
    const may = () => {
      if (GIVEN.has(m.t.state) || owners.get(m.t.transfer)?.standing === "given") throw refusal(409, `the chat is ${m.t.to.name}'s already: move it back from there`, { given: true });
      return m.t.state !== "cancelled" || ((!!ticket || !!m.t.line) && !m.stop);
    };
    return instead(m, may, () => {
      reached(m, ways, ticket);
      m.progress = null;
      free(m);
      end(m, "cancelled");
      under(m, letGo);
    });
  }

  return {
    /** Every move that is not over, and those that ended since Filament started. */
    all() {
      ready();
      return [...moves.values()].map(view);
    },
    /** @param {string} transfer */
    get: (transfer) => view(moveOf(transfer)),
    /**
     * Why a chat that was given away is not to be deleted here, or null: that machine has not opened it yet, and where
     * what it was sent is gone there, all of it goes from here once more. One that does not answer for UNOPENED_MS may
     * never again: the copy is the person's to delete. @param {string} chat
     */
    unopened(chat) {
      if (!started) return owners.awayOf(chat)?.standing === "given" ? notYet() : null;
      const m = [...moves.values()].find(({ t }) => ["giving", "given"].includes(t.state) && t.ids.includes(chat));
      return m && now() - m.t.at < UNOPENED_MS ? `this chat was given to ${m.t.to.name}, which has not opened it yet: it stays here until then, or for ${UNOPENED_MS / 86_400_000} days` : null;
    },
    /**
     * Why a chat goes on nowhere else, or on no new branch of that name, by what the chats and their repository say here:
     * no project is read, and no machine asked. "" where nothing is in the way. @param {string} chat @param {string} branch
     */
    async mayGo(chat, branch) {
      const f = chatFamily(archive(), chat, { flowsOf });
      if (!f) return "there is no such chat";
      const going = [...moves.values()].find((m) => m.t.ids.includes(chat) && UNDER_WAY.has(m.t.state));
      if (going) return `it is on its way to ${going.t.to.name} already`;
      if (f.blockers.length) return f.blockers[0].text.replace(/\.$/, "");
      if (!branch) return "";
      const at = await git.branchFor(workOf(chat), branch);
      return at ? at.bad : "the chat works in no git repository with a commit: there is nothing to make a branch of";
    },
    /** Whether nothing of it is under way, nor will be by itself. @param {string} transfer */
    resting(transfer) {
      const m = moveOf(transfer);
      return !m.stop && !m.late;
    },

    /**
     * The sheet of a move, read anew: again as the person picks another folder or what goes. The ticket is one the person
     * opened there for this transfer, else one this Filament opens there now. Answers at once; what it finds is told, and
     * read by `get`. `line`: the other machine asks for the chat, and holds its line.
     * @param {{ chat: string, transfer: string, to: { id: string, name?: string }, line?: boolean, ways?: Way[], ticket?: string, folder?: string, take?: string[], leave?: string[], branch?: string, way?: string }} o
     */
    async look({ chat, transfer, to: machine, line: called = false, ways: given, ticket: opened, folder = "", take = [], leave = [], branch = "", way = "" }) {
      const words = (/** @type {any} */ v) => Array.isArray(v) && v.every((x) => typeof x === "string");
      ready();
      if (!isTransfer(transfer) || typeof machine?.id !== "string" || !machine.id || !words(take) || !words(leave)) throw refusal(400, "chat, transfer and to are required");
      if (opened && (!machine.name || !Array.isArray(given) || !given.length || given.some((w) => typeof w?.url !== "string"))) throw refusal(400, "a ticket comes with the machine's name and the ways to it");
      if (!archive().chainHead(String(chat))) throw refusal(404, "no such session");
      const { to, ways, ticket } = called ? { to: machine, ways: [], ticket: "" } : opened ? { to: machine, ways: given ?? [], ticket: opened } : await ticketAt({ machine: machine.id, transfer });
      for (const m of moves.values()) if (m.t.state === "asked" && m.t.transfer !== transfer && now() - m.t.at > SHEET_MS) await this.cancel(m.t.transfer);
      const had = moves.get(transfer);
      /** @type {Going} */
      const t = {
        role: "here", transfer, state: "look", at: now(), chat: String(chat), to: { id: String(to.id), name: String(to.name) }, ways: ways.map((w) => ({ url: w.url, fingerprint: w.fingerprint ?? null })),
        ticket: seal(ticket, key()), seal: had?.t.seal ?? seal(randomBytes(32).toString("base64"), key()), folder: String(folder), take, leave, branch: String(branch || "").trim(), way: /** @type {Way_} */ (["in", "beside", "copy"].includes(way) ? way : ""), by: null, summary: false,
        n: now(), ids: [String(chat)], going: null, sheet: null, print: "", ...(called ? { line: true } : {}),
      };
      const m = had ?? kept(t);
      const may = () => {
        if (!["look", "asked", "failed"].includes(m.t.state)) throw refusal(409, "this move is under way");
        if (m.t.chat !== t.chat) throw refusal(409, "this transfer is another chat's");
      };
      return instead(m, may, () => {
        try {
          set(m, "look", { ...t, n: m.t.n, ...(m.t.landed ? { landed: true } : {}) });
        } catch (e) {
          // One that was never kept is none: it is looked at again as a new one.
          if (!had) moves.delete(transfer);
          throw e;
        }
        under(m, looking);
      });
    },

    /**
     * The person's yes to a sheet, by its `print`: refused, and read anew, where what they were shown is not how it
     * stands. Said twice, it is one move. `summary`: whether the agent writes the one the sheet speaks of.
     * @param {string} transfer @param {{ print: string, summary?: boolean }} o
     */
    go(transfer, { print, summary = true }) {
      const m = moveOf(transfer);
      if (m.pressed && m.pressed.print === print) return m.pressed.answer;
      const answer = pressed(m, String(print || ""), summary).finally(() => void (m.pressed?.answer === answer && (m.pressed = null)));
      m.pressed = { print, answer };
      return answer;
    },

    /**
     * Tried again from where it stands — after a failure, or once that machine can be reached — over the ways and with the
     * ticket given, else new ones where this Filament opens one. @param {string} transfer @param {{ ways?: Way[], ticket?: string }} [o]
     */
    async again(transfer, o = {}) {
      const m = moveOf(transfer);
      const { ways, ticket } = await renewed(m, o);
      const may = () => {
        if (!UNDER_WAY.has(m.t.state) && m.t.state !== "failed") throw refusal(409, "there is nothing of this move to try again");
        if (!m.t.sheet?.there) throw refusal(409, "look at it again", { changed: true });
        if (!GIVEN.has(m.t.state)) noOther(m, m.t.ids);
      };
      return instead(m, may, () => {
        reached(m, ways, ticket);
        m.asks = 0;
        under(m, drive);
      });
    },

    /**
     * Taken back: the chats stay, and what came there goes. Never once they were given. Asked again where that machine
     * would not hear of it, with a ticket it takes. @param {string} transfer @param {{ ways?: Way[], ticket?: string }} [o]
     */
    cancel: async (transfer, o = {}) => cancelled(moveOf(transfer), o),

    /** As Filament starts, its archive open: every move goes on from what the disk says of it. */
    start() {
      /** Those whose word cannot be read now: what is held for them stays so till it can. @type {Set<string>} */
      const unread = new Set();
      for (const transfer of records.transfers()) {
        const t = records.read(transfer);
        if (t) kept(t);
        else if (records.has(transfer)) unread.add(transfer);
      }
      // All are known before one goes on: it may go in place of another.
      for (const m of [...moves.values()]) {
        const { t } = m;
        if (t.state === "done") under(m, finished);
        else if (UNDER_WAY.has(t.state) || owners.get(t.transfer)?.standing === "given") under(m, drive);
        else {
          free(m);
          if (t.state !== "failed") under(m, letGo); // cancelled, or a sheet nobody answered
        }
      }
      // Held for a move nothing is known of any more: a chat is given by this machine's word alone, and it gave none.
      for (const o of owners.all())
        if (o.standing === "held" && !moves.has(o.transfer) && !unread.has(o.transfer)) {
          try {
            owners.free(o.transfer);
          } catch (/** @type {any} */ e) {
            log("warn", `[move] chats held for a move nothing is kept of could not be let go of: they are as Filament starts again (${e?.message || e})`);
            continue;
          }
          log("warn", `[move] ${o.chats.length === 1 ? "a chat was" : `${o.chats.length} chats were`} held for a move to ${o.other.name} that nothing is kept of: written here again`);
        }
      started = true;
    },
    /** What is under way stops where it is: the next start goes on from there. */
    async stop() {
      stopping = true;
      for (const m of moves.values()) {
        if (m.late) clearTimeout(m.late);
        m.stop?.abort(copyFailure("Filament is stopping", "ENDED"));
      }
      await Promise.all([...moves.values()].map((m) => m.ended));
    },
  };
}

/** @typedef {ReturnType<typeof createChatHandover>} ChatHandover */
