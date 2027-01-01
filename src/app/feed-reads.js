// @ts-check
// What the feed of this machine's chats (services/chat-feed.js) is made of, read here: the chats' list, the runs and the
// newest events of the turns that go, the agents that work for them, what works beside them, every ask that waits for
// the person, the last reply of each chat finished unread, the projects, and how loaded the machine is. Read once and
// kept; what an event moves is read again, and nothing else (`hears`). The rows themselves are made by the page's own
// rules (`rules`, ui/harness/lib/feed-rows.js, handed in at the server's start), so a phone and this machine's left bar
// say one chat the same way.
//
// A folder's branch and a repository's remote take git a while, and the machine's load a moment: no row waits for them.
// Each is read behind the look that asks, and said by the next (`poke`).
import { AT_ONCE, fewAtOnce } from "../core/at-once.js";
import { breather } from "../core/breather.js";
import { cut } from "../core/text.js";
import { maskAnswer } from "../services/mcp-servers.js";
import { runsListed } from "./at-work.js";

/** The kinds of chat a machine's list is told by, as another machine's app asks for them (desktop/lib/watch.js `CHATS_PATH`). */
const KINDS = ["interactive", "fork", "team"];
/** The chats one read of the list takes, and the most reads of it. */
const CHATS_PAGE = 200;
const PAGES_MOST = 10;
/** The most chats read again by their ids at once: past it the list is read whole. */
const SOME_MOST = 100;
/** The runs the feed keeps in view: past what a page asks for, so a failure is not lost under a busy hour's. */
const RUNS_MOST = 200;
/** The newest chats finished unread whose last reply is read, and how much of it is told. */
const ENDS_MOST = 60;
const END_CHARS = 400;
/** The longest form of a coding agent's told with its ask: one past it is read with the chat's asks. */
const FORM_CHARS = 16_000;
/** What is looked at again by its age alone, for what an event did not say. */
export const FEED_EVERY = Object.freeze({ clock: 30_000, runs: 60_000, work: 60_000, asks: 60_000, crews: 60_000, chats: 5 * 60_000, projects: 5 * 60_000, places: 5 * 60_000 });

/** The events that move a chat's own row. */
const MOVES_CHAT = new Set(["turn", "named", "there", "chat-move", "chat-owner", "sessions-moved"]);
/** Those that move what works beside its turns. */
const MOVES_WORK = new Set(["commands", "come-back", "idle-wake", "wake-again", "stretch", "waits", "flow"]);
/** Those of a sub-agent that move no row: its words, what its chat's reader has read, its spend. */
const NO_ROW = new Set(["subagent-read", "subagent-envelopes", "subagent-carried", "subagent-cache"]);

/**
 * The rules the rows are made by (ui/harness/lib/feed-rows.js `FEED_RULES`), as they are used here.
 * @typedef {{
 *   tail: number, types: readonly string[], follow: (runs: readonly any[]) => any[], fold: (fold: any, events: readonly any[]) => any,
 *   crews: (runs: readonly any[], threads: ReadonlyMap<string, readonly any[]>) => string[],
 *   folders: (sessions: ReadonlyMap<string, any>) => { folder: string, apart: boolean, chain: string }[],
 *   chats: (o: any) => import("../services/chat-feed.js").FeedRow[], now: (o: any) => import("../services/chat-feed.js").FeedRow[],
 * }} FeedRules
 */

/**
 * @param {{
 *   memory: any, runs: import("../services/runs.js").RunLog, sessions: any, subagents: any,
 *   listed: ReturnType<typeof import("./chats-listed.js").createChatsListed>, atWork: () => import("./at-work.js").AtWork,
 *   asksIn: (chain: string) => import("./asks-waiting.js").Ask[], cardsIn?: (chain: string) => ({ id: string } & Record<string, any>)[], cardChats?: () => string[], place: (folder: string, apart: boolean, fresh: boolean) => Promise<any>,
 *   load: () => Promise<any>, rules: FeedRules, now?: () => number,
 * }} o  `place`: a folder as git last read it, `fresh` as it reads it now; null for one it may not or cannot read
 */
export function createFeedReads({ memory, runs, sessions, subagents, listed, atWork, asksIn, cardsIn = () => [], cardChats = () => [], place, load, rules, now = Date.now }) {
  /** The chats' list, by id. @type {Map<string, any>} */
  let chats = new Map();
  /** @type {any[]} */
  let projects = [];
  /** Each project's repository's remote's key, those read. @type {Map<string, string | null>} */
  let keys = new Map();
  /** @type {any[]} */
  let list = [];
  /** The newest events of each turn that goes or waits, folded, and how many it had said by then. @type {Map<string, any>} */
  const folds = new Map();
  /** @type {Map<string, number>} */
  const folded = new Map();
  /** @type {Map<string, any[]>} */
  const crews = new Map();
  /** @type {import("./at-work.js").AtWork | null} */
  let work = null;
  /** The asks and the cards that wait in each chat, as rows. @type {Map<string, import("../services/chat-feed.js").FeedRow[]>} */
  const asks = new Map();
  /** Each folder as git last read it. @type {Map<string, any>} */
  let places = new Map();
  /** Each chat finished unread with its last reply, and what its list's row said as it was read. @type {Map<string, { of: string, row: import("../services/chat-feed.js").FeedRow | null }>} */
  const ends = new Map();
  /** @type {any} */
  let loaded = null;
  /** How many times the Spaces moved. */
  let spaces = 0;
  /** The chats a compaction is said to run in, and the asks sub-agents are said to wait on: their progress is said many times. @type {Set<string>} */
  const compacting = new Set();
  /** @type {Map<string, unknown>} */
  const asking = new Map();
  /** The sub-agents' runs said to go. @type {Set<string>} */
  const crewRuns = new Set();
  /** The folders whose branch is to be read again, and the chats whose folders' are; `all`: every one's. */
  const stale = { all: false, /** @type {Set<string>} */ folders: new Set(), /** @type {Set<string>} */ chains: new Set() };
  /** The slow reads under way, and whether one asked meanwhile goes after it. @type {Map<string, { again: boolean }>} */
  const slow = new Map();

  /** A slow read begun, nobody waiting for it: one at a time by its name. @param {string} name @param {() => Promise<void>} read */
  const behind = (name, read) => {
    const going = slow.get(name);
    if (going) return void (going.again = true);
    const mine = { again: true };
    slow.set(name, mine);
    void (async () => {
      while (mine.again) {
        mine.again = false;
        await read().catch(() => {});
      }
      slow.delete(name);
    })();
  };
  /** One chat's read, or run's: a record that cannot be read leaves out its own row, never the rest. @template T @param {() => T} read @param {T} none @returns {T} */
  const alone = (read, none) => {
    try {
      return read();
    } catch {
      return none;
    }
  };
  /** The chats an event is of. @param {any} p @returns {string[]} */
  const chainsOf = (p) => [...new Set([...(p.chainIds || []), ...(p.move?.chats || []), ...(p.chainId ? [p.chainId] : [])].map(String))];

  /**
   * What an event moves, as keys: `chat:<id>`, a chat's own row; `ask:<id>`, the asks that wait in it; `crew:<id>`, its
   * agents, and `agents`, which of their runs go; `run:<id>`, a turn's newest events; `place:<folder>`, its branch;
   * `chats`, `projects`, `runs`, `work`, `asks`, `places`, `spaces`, all of that kind.
   * @param {any} p @param {string} topic @returns {string[]}
   */
  function hears(p, topic) {
    const type = String(p?.type || "");
    if (topic === "runs") {
      if (p.kind !== "subagent") return [`run:${p.id}`];
      // A sub-agent's run moves its chat's rows as it begins and as it ends, however much it says between.
      const goes = p.status === "running";
      if (goes && crewRuns.has(p.id)) return [];
      if (goes) crewRuns.add(p.id);
      else crewRuns.delete(p.id);
      return ["agents", ...(p.chain ? [`crew:${p.chain}`] : [])];
    }
    if (topic === "turns") {
      if (type === "ask") return [`ask:${p.chainId}`, "runs", `crew:${p.chainId}`];
      if (type === "sessions-moved" && !Array.isArray(p.chainIds)) return ["chats", "projects"];
      if (MOVES_CHAT.has(type)) return [...chainsOf(p).map((c) => `chat:${c}`), ...(type === "turn" ? [`ask:${p.chainId}`, "work"] : [])];
      return MOVES_WORK.has(type) ? ["work"] : [];
    }
    if (topic === "compactions") {
      // A question that ended with no answer's turn: its time was out, or its chat was rewound past it.
      if (type === "question-over") return [`ask:${p.chainId}`, "runs"];
      if (type !== "compaction-progress") return [];
      const [chain, runs] = [String(p.chainId), p.progress != null];
      if (compacting.has(chain) === runs) return [];
      if (runs) compacting.add(chain);
      else compacting.delete(chain);
      return ["work"];
    }
    if (topic === "subagents") {
      if (!p.chainId || NO_ROW.has(type)) return [];
      if (type === "subagent-progress") {
        const ask = p.progress?.asking?.n;
        if (asking.get(p.id) === ask) return [];
        if (ask === undefined) asking.delete(p.id);
        else asking.set(p.id, ask);
      }
      return [`crew:${p.chainId}`, `ask:${p.chainId}`];
    }
    // A chat's graph: only its card that offers tasks side by side is a row, and it moves with nothing else.
    if (topic === "graph") {
      const had = asks.get(String(p.chainId))?.find((r) => r.card?.side)?.id;
      const has = p.graph?.offer ? `card:side.${p.chainId}.${p.graph.offer.at}` : undefined;
      return had === has ? [] : [`ask:${p.chainId}`];
    }
    // A chat's settings written: its pin, its unread mark, its place in the archive; and the model and the mode it goes on
    // with, which what waits in it says too.
    if (topic === "settings") return type === "settings" ? chainsOf(p).flatMap((c) => (asks.has(c) ? [`chat:${c}`, `ask:${c}`] : [`chat:${c}`])) : [];
    // A Space's button that starts or ends is said by its dashboard's name; a version published or an artifact deleted
    // may be a Space's app.
    if (topic === "space" && p.dashboard) return ["spaces", "work"];
    if (topic === "space" || (topic === "artifacts" && (p.v || p.change === "deleted"))) return ["spaces"];
    if (topic === "git") return type === "git-moved" ? (p.folders || []).filter((/** @type {string} */ f) => places.has(f)).map((/** @type {string} */ f) => `place:${f}`) : [];
    return [];
  }

  /** @param {Record<string, any>} o */
  const chatsRead = (o) => listed.sessions("", { kinds: KINDS, archived: "exclude", internal: "exclude", ...o });
  async function readChats() {
    const breathe = breather();
    /** @type {Map<string, any>} */
    const read = new Map();
    let whole = false;
    for (let page = 0; page < PAGES_MOST && !whole; page++) {
      const rows = chatsRead({ limit: CHATS_PAGE, offset: page * CHATS_PAGE });
      // One that moved to the top meanwhile comes twice, and is kept once.
      for (const s of rows) if (!read.has(String(s.id))) read.set(String(s.id), s);
      whole = rows.length < CHATS_PAGE;
      if (!whole) await breathe();
    }
    // One that left the list between two pages moved the next up a row, past the page it was to come in.
    const missed = whole ? [...chats.keys()].filter((id) => !read.has(id)) : [];
    chats = read;
    readSome(missed);
  }
  /** These chats' rows read again: one the list has no more, archived or gone, goes. @param {string[]} ids */
  function readSome(ids) {
    for (let i = 0; i < ids.length; i += SOME_MOST) {
      const some = ids.slice(i, i + SOME_MOST);
      const got = new Map(chatsRead({ ids: some, limit: some.length }).map((s) => [String(s.id), s]));
      for (const id of some) {
        if (got.has(id)) chats.set(id, got.get(id));
        else chats.delete(id);
      }
    }
  }
  /**
   * These chats' rows read again, and, where one came or went, those of the threads it moves: a thread whose lead is
   * archived says so, and which chat it stands under meanwhile. @param {string[]} ids
   */
  function readMoved(ids) {
    const had = new Set(ids.filter((id) => chats.has(id)));
    readSome(ids);
    const turned = new Set(ids.filter((id) => chats.has(id) !== had.has(id)));
    if (turned.size) readSome([...chats.values()].filter((s) => s.threadOf && (turned.has(String(s.threadOf)) || "threadUnder" in s)).map((s) => String(s.id)));
  }
  /** @param {any} r  a turn that goes or waits */
  function readFold(r) {
    let fold = folds.get(r.id) || null;
    const said = Number(r.events) || 0;
    if (fold && said <= (folded.get(r.id) ?? -1)) return;
    folded.set(r.id, said);
    let since = Math.max(fold?.n || 0, said - rules.tail);
    for (;;) {
      const page = runs.events(r.id, { since, limit: rules.tail, types: [...rules.types] });
      fold = rules.fold(fold, page?.events || []);
      folds.set(r.id, fold);
      if ((page?.events.length || 0) < rules.tail || fold.n <= since) return;
      since = fold.n;
    }
  }
  /** @param {string} chain */
  function readCrew(chain) {
    crews.set(chain, subagents.list(chain, { head: true }));
    // Work brought into the folder since no longer waits: its row moves as that is found.
    subagents.settleWaiting?.(chain, { person: true });
  }
  /** Every ask and card that waits in these chats; `all`, in every other that may have one too. @param {string[]} chains @param {boolean} all */
  function readAsks(chains, all) {
    const waits = !all ? chains : new Set([
      ...chains,
      ...asks.keys(),
      ...cardChats(),
      ...(memory.archive?.pausedChats?.() || []),
      ...list.filter((r) => r.endedAt == null && r.meta?.chain).map((r) => String(r.meta.chain)),
      ...(subagents.atWork?.() || []).map(String),
    ]);
    for (const chain of waits) {
      const rows = alone(() => asksIn(chain), []).map(({ form, judged, ...ask }) => {
        const more = form || judged ? { ...(form ? { form } : {}), ...(judged ? { judged } : {}) } : null;
        const whole = more && JSON.stringify(more).length <= FORM_CHARS;
        return maskAnswer({ id: `ask:${ask.id}`, chain, ask: { ...ask, ...(whole ? more : more ? { formApart: true } : {}) } });
      });
      for (const { id, ...card } of alone(() => cardsIn(chain), [])) rows.push(maskAnswer({ id: `card:${id}`, chain, card }));
      if (rows.length) asks.set(chain, rows);
      else asks.delete(chain);
    }
  }
  /** The last reply of each of the newest chats finished unread. @param {ReadonlySet<string>} again  those whose reply is read anew */
  async function readEnds(again) {
    const breathe = breather();
    const unread = [...chats.values()].filter((s) => s.unread && !s.away && !s.there).sort((a, b) => Number(b.lastAt) - Number(a.lastAt)).slice(0, ENDS_MOST);
    const here = new Set(unread.map((s) => String(s.id)));
    for (const id of ends.keys()) if (!here.has(id)) ends.delete(id);
    for (const s of unread) {
      const id = String(s.id);
      const of = `${s.lastAt}\n${s.turns}\n${!!s.unreadStays}`;
      if (!again.has(id) && ends.get(id)?.of === of) continue;
      const { busy, asking, last } = alone(() => sessions.besideFacts(id), { busy: false, asking: false, last: null });
      ends.set(id, {
        of,
        row: !last || busy || asking ? null : {
          id: `end:${id}`, chain: id, turn: last.n, text: cut(last.text.slice(0, END_CHARS * 4).trim(), END_CHARS), at: last.endedAt,
          ...(last.failed ? { failed: true, why: cut(last.why, END_CHARS) } : {}), ...(last.stopped ? { stopped: true } : {}),
          // Marked unread by the person's own hand: nothing finished just now.
          ...(s.unreadStays ? { stays: true } : {}),
        },
      });
      await breathe();
    }
  }
  /** The branches of the newest chats' folders: those that are `stale` and those never read. @param {(keys: string[]) => void} poke */
  const readPlaces = (poke) =>
    behind("places", async () => {
      const { all, folders, chains } = { ...stale };
      Object.assign(stale, { all: false, folders: new Set(), chains: new Set() });
      const wanted = rules.folders(chats);
      /** @type {Map<string, any>} */
      const read = new Map();
      await fewAtOnce(wanted, async ({ folder, apart, chain }) => {
        const again = all || chains.has(chain) || folders.has(folder) || !places.has(folder);
        // Its age alone says nothing moved it: read as git has it now, a few at a time.
        read.set(folder, again ? await place(folder, apart, all && places.has(folder)).catch(() => null) : places.get(folder));
      }, AT_ONCE);
      const moved = read.size !== places.size || [...read].some(([f, p]) => JSON.stringify(p) !== JSON.stringify(places.get(f)));
      places = read;
      if (moved) poke(["placed"]);
    });
  /** @param {(keys: string[]) => void} poke */
  const readKeys = (poke) =>
    behind("keys", async () => {
      // Those read in a moment are said first; one git cannot read just now keeps the key it had.
      for (const wait of [undefined, Infinity]) {
        const read = new Map((await listed.projectsWithRemotes(projects, wait)).map((p) => [String(p.id), (p.remoteKey === undefined ? keys.get(String(p.id)) : p.remoteKey) ?? null]));
        const moved = JSON.stringify([...read]) !== JSON.stringify([...keys]);
        keys = read;
        if (moved) poke(["placed"]);
      }
    });
  /** @param {(keys: string[]) => void} poke */
  const readLoad = (poke) =>
    behind("load", async () => {
      loaded = roundLoad(await load());
      poke(["load"]);
    });

  /**
   * The rows of the kinds these keys touch, each kind whole.
   * @param {ReadonlySet<string>} moved @param {(keys: readonly string[]) => void} poke
   * @returns {Promise<Record<string, import("../services/chat-feed.js").FeedRow[]>>}
   */
  async function look(moved, poke) {
    if (!memory.archive) throw Object.assign(new Error(`no archive: ${memory.archiveWhy?.() || "it is not open"}`), { status: 503 });
    const is = (/** @type {string} */ key) => moved.has("all") || moved.has(key);
    const named = (/** @type {string} */ kind) => [...moved].filter((k) => k.startsWith(`${kind}:`)).map((k) => k.slice(kind.length + 1));
    const some = new Set(named("chat"));

    const listMoved = is("chats") || some.size > 0;
    if (is("chats") || some.size > SOME_MOST) await readChats();
    else if (some.size) readMoved([...some]);
    // A chat in a folder none worked in before brings its project with it.
    const known = new Set(projects.map((p) => String(p.id)));
    const projectsMoved = is("projects") || [...some].some((id) => chats.get(id)?.project && !known.has(String(chats.get(id).project)));
    if (projectsMoved) {
      projects = listed.projects();
      readKeys(poke);
    }

    const ran = new Set(named("run"));
    const held = new Map(list.map((r) => [String(r.id), r]));
    // A turn that began or ended is its chat's last; an agent's run is no chat's.
    const turned = is("runs") || [...ran].some((id) => !held.has(id) || held.get(id).endedAt != null);
    if (turned || is("agents")) list = runsListed({ runs, memory, sessions }, { limit: RUNS_MOST });
    const follow = rules.follow(list);
    for (const id of [...folds.keys()]) if (!follow.some((r) => r.id === id)) [folds, folded].forEach((kept) => kept.delete(id));
    for (const r of follow) if (!folds.has(r.id) || is("runs") || ran.has(String(r.id))) alone(() => readFold(r), undefined);
    if (is("work") || !work) work = atWork();
    const crewsMoved = new Set(named("crew"));
    const crewed = rules.crews(list, crews);
    for (const chain of [...crews.keys()]) if (!crewed.includes(chain)) crews.delete(chain);
    for (const chain of crewed) if (!crews.has(chain) || is("crews") || crewsMoved.has(chain)) alone(() => readCrew(chain), undefined);

    stale.all ||= is("places");
    for (const chain of some) stale.chains.add(chain);
    for (const folder of named("place")) stale.folders.add(folder);
    if (listMoved || stale.all || stale.folders.size) readPlaces(poke);
    if (is("clock") || !loaded) readLoad(poke);
    const asked = named("ask");
    if (is("asks") || asked.length) readAsks(asked, is("asks"));
    if (is("spaces")) spaces++;

    const placeOf = (/** @type {string} */ folder) => places.get(folder) || null;
    const placed = moved.has("placed");
    /** @type {Record<string, import("../services/chat-feed.js").FeedRow[]>} */
    const rows = {};
    if (listMoved || turned || placed || projectsMoved) {
      const shelved = new Set(projects.filter((p) => p.archived).map((p) => String(p.id)));
      rows.chats = rules.chats({ sessions: chats, runs: list, shelved, keys, place: placeOf });
      await readEnds(some);
      rows.ends = [...ends.values()].flatMap((e) => (e.row ? [e.row] : []));
    }
    if (projectsMoved || placed) rows.projects = projects.map((p) => projectRow(p, keys));
    if (is("asks") || asked.length || listMoved) rows.asks = [...asks].flatMap(([chain, waiting]) => (chats.has(chain) && !chats.get(chain).away ? waiting : []));
    if ([...moved].some((k) => !["load", "spaces", "asks"].includes(k) && !k.startsWith("place:") && !k.startsWith("ask:"))) rows.now = rules.now({ sessions: chats, runs: list, folds, threads: crews, atWork: work, place: placeOf, now: now() });
    if (is("spaces")) rows.spaces = [{ id: "spaces", moved: spaces }];
    if (is("load") && loaded) rows.load = [{ id: "load", ...loaded }];
    return rows;
  }
  return { hears, look };
}

/** A project as the left bar lists it. @param {any} p @param {ReadonlyMap<string, string | null>} keys */
const projectRow = (p, keys) => ({
  id: `project:${p.id}`,
  project: String(p.id),
  name: String(p.name || ""),
  cwd: String(p.cwd || ""),
  seen: Number(p.last_seen) || 0,
  remoteKey: keys.get(String(p.id)) ?? null,
  ...(p.archived ? { archived: true } : {}),
  ...(p.outside ? { outside: true } : {}),
});

/**
 * How loaded the machine is (services/machine-load.js `MachineLoad`), in steps of a hundredth: a row that moves with
 * every byte would be told at every look. When it was read is left out for the same reason. @param {any} l
 */
function roundLoad({ at: _, cpu, memory, disks }) {
  const step = (/** @type {number} */ n, /** @type {number} */ all) => (all > 0 ? Math.round((Math.round((n / all) * 100) / 100) * all) : n);
  return {
    cpu: { ...cpu, busyPercent: cpu.busyPercent == null ? null : Math.round(cpu.busyPercent) },
    memory: { ...memory, availableBytes: step(memory.availableBytes, memory.totalBytes) },
    disks: disks && disks.map((/** @type {any} */ d) => ({ ...d, freeBytes: step(d.freeBytes, d.totalBytes) })),
  };
}
