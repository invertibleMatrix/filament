// @ts-check
// The feed a hosted Filament tells its website what its chats say by (docs/GUIDE.md, "The feed to your website"): each
// finished message, step, sub-agent, question and cost posted to one address in order, and again until it is taken
// (services/outbox.js). What is told is read from what Filament keeps anyway: the archive says which turns a chat has,
// each turn's run log what was said in it. News only says when to look, so what a restart, a stop or an address away for
// days left untold is found at the next look.
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { COPY_EVENTS, chatCopy, costOf, picturesOf, runItems, saidIn } from "../core/chat-export.js";
import { redactSecrets } from "../core/redact.js";
import { headChars } from "../core/text.js";
import { byOfTurn } from "../core/turn-by.js";
import { UNREAD_VISITOR, visitorOf } from "../services/embed.js";
import { createOutbox } from "../services/outbox.js";
import { typedByDeveloper } from "../services/runs.js";
import { usageOf } from "../services/spend.js";

/** The runs that are a chat's own turns. */
const TURN_RUNS = new Set(["agent-turn", "coding-agent"]);
/** The chats a feed of every chat tells of: a chat's own, none of a sub-agent's or a job's. */
const CHAT_KINDS = ["interactive", "fork"];
const TELLS = new Set([...COPY_EVENTS, "run-start"]);
/** A chat's news is gathered this long before it is read. */
const GATHER_MS = 200;
/** Where too much waits for the address, or the drive refused a write, the chats are looked at again this often. */
const RETRY_MS = 5000;
const POST_MS = 30_000;
const PAGE = 500;
/** The most of one text an item carries: the rest is the chat's, which the website may ask for whole. */
const TEXT_MOST = 250_000;
/** The answers that say what was sent is not to be taken, however often it is sent. */
const UNFIT = Object.freeze([400, 413, 422]);
/** What waits for the address holds a stop of an idle Filament at most this long. */
export const FEED_HOLDS_MS = 60_000;

/**
 * What was told of a chat. `told`: every turn up to it, to its end, and `toldAt` when that one began; a later one's runs
 * are in `runs`, each read up to `upTo`. `agents`: the sub-agents told as running. `undone`: the turns told as undone, as ranges.
 * @typedef {{ upTo: number, begun?: true, ended?: true, lost?: true, count?: number, at?: number }} RunMark
 * @typedef {{ title: string, visitor: string, turns: number, undone: number[][], spent: string, told: number, toldAt: number, runs: Record<string, RunMark>, agents: Record<string, { turn: number, run: string }> }} ChatMark
 */

/** Numbers in order as ranges, `[from, to]` each. @param {number[]} ns */
const ranges = (ns) => {
  /** @type {number[][]} */
  const out = [];
  for (const n of ns) {
    const last = out.at(-1);
    if (last && last[1] === n - 1) last[1] = n;
    else out.push([n, n]);
  }
  return out;
};

/**
 * An item as it goes out: with no key or token whole, none of what its chat keeps out (`privacy.redact`), and a text past
 * `TEXT_MOST` cut (`cut`). @param {Record<string, any>} item @param {((text: string) => string) | null} redact
 */
const outgoing = (item, redact) => {
  const x = /** @type {Record<string, any>} */ (copyClean(item, redact));
  if (typeof x.text !== "string" || x.text.length <= TEXT_MOST) return x;
  return { ...x, text: headChars(x.text, TEXT_MOST), cut: true };
};
/** The fields of a copy that name something, and are read back by their names. */
const NAMING = new Set(["type", "id", "chat", "run", "runs", "ref", "mediaType", "visitor", "n", "state", "by", "tool", "kind"]);
/**
 * A chat's copy, or an item of the feed, with its keys and tokens masked and what its chat keeps out left out.
 * @param {any} v @param {((text: string) => string) | null} redact @returns {any}
 */
export function copyClean(v, redact) {
  if (typeof v === "string") return redactSecrets(redact ? redact(v) : v);
  if (Array.isArray(v)) return v.map((x) => copyClean(x, redact));
  if (!v || typeof v !== "object") return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, NAMING.has(k) ? x : copyClean(x, redact)]));
}

/**
 * @param {{
 *   dataDir: string | null, name: () => string, archive: () => any, transcript: (chat: string, o: any) => any, agent: (chat: string, id: string) => any,
 *   runs: import("../services/runs.js").RunLog,
 *   events: { subscribe: (topic: string, fn: (p: any, entry: { topic: string }) => void) => () => void },
 *   ready: () => boolean, redactor?: (chat: string) => ((text: string) => string) | null, log?: (level: string, msg: string) => void, now?: () => number, fetch?: typeof globalThis.fetch,
 *   gatherMs?: number, retryMs?: number, box?: Record<string, any>,
 * }} o  `ready`: the archive is open and Filament is not stopping. `agent`: a chat's sub-agent as it stands, by its id.
 *   `redactor`: what a chat keeps out of what is read of it, null for nothing
 */
export function createOutsideFeed({ dataDir, name, archive, transcript, agent, runs, events, ready, redactor = () => null, log = () => {}, now = Date.now, fetch = globalThis.fetch, gatherMs = GATHER_MS, retryMs = RETRY_MS, box = {} }) {
  /** @type {import("../services/embed.js").EmbedFeed | null} */
  let to = null;
  /** @type {ReturnType<typeof createOutbox> | null} */
  let out = null;
  /** @type {(() => void) | null} */
  let stopHearing = null;
  /** The chats with news: true where more than its running turn may have moved. @type {Map<string, boolean>} */
  const news = new Map();
  let newsSince = 0;
  /** The chats of before this start are still to be looked through. */
  let unlooked = 0;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  /** @type {Promise<void> | null} */
  let going = null;
  /** Why the feed could not begin, and since when. @type {{ since: number, why: string } | null} */
  let failed = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let again = null;

  /** @param {import("../services/outbox.js").Batch} batch @param {AbortSignal} signal */
  const post = async (batch, signal) => {
    if (!to) throw new Error("the feed is off");
    const r = await fetch(to.url, {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/json", ...(to.token ? { authorization: `Bearer ${to.token}` } : {}) },
      body: JSON.stringify({ feed: batch.feed, name: name(), items: batch.items }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(POST_MS)]),
    });
    await r.body?.cancel().catch(() => {});
    if (!r.ok) throw Object.assign(new Error(`it answered ${r.status}`), { unfit: UNFIT.includes(r.status) });
  };
  /** An item the address will not take, as it is told instead: what it is of, and that its words were left out. @param {import("../services/outbox.js").Item} item */
  const bare = (item) => Object.assign({ n: item.n, at: item.at, left: true }, Object.fromEntries(["type", "chat", "turn", "run", "id", "by", "state", "visitor"].flatMap((k) => (item[k] === undefined ? [] : [[k, item[k]]]))));

  /** Whose chat it is where the feed tells of it: a visitor's id, or "" for one of the person's; null for one it does not tell of. @param {string} chat @param {string} kind */
  const told = (chat, kind) => {
    const visitor = visitorOf(archive(), chat);
    if (visitor === UNREAD_VISITOR) return null;
    return visitor ?? (to?.all && CHAT_KINDS.includes(kind || "interactive") ? "" : null);
  };
  /** @param {{ data: string, mediaType: string }[]} pictures */
  const kept = (pictures) => runs.keepImages(pictures).images.filter((/** @type {any} */ x) => x?.ref).map((/** @type {any} */ x) => ({ ref: String(x.ref), mediaType: String(x.mediaType) }));

  /** Items put with how far the chat was read. @param {ReturnType<typeof createOutbox>} box @param {string} chat @param {Record<string, any>[]} items @param {ChatMark | null} mark */
  const tell = (box, chat, items, mark) => {
    const redact = items.length && mark ? redactor(chat) : null;
    return box.put(items.map((x) => outgoing(x, redact)), { [`chat:${chat}`]: structuredClone(mark) });
  };

  /** How a turn's telling opens. @param {any} row @param {string} run @param {string[]} made @returns {Record<string, any>[]} */
  const opening = (row, run, made) => {
    const at = { chat: row.chat, turn: row.n, run, at: row.startedAt };
    const by = byOfTurn(row);
    const { text } = saidIn({ user: row.user, deliveries: row.meta.deliveries });
    const pictures = kept(picturesOf(row.user?.content));
    return [
      { type: "turn", ...at, state: "running", runs: made, ...(by === "person" ? {} : { by: "filament" }) },
      ...(by === "person" ? [{ type: "message", ...at, by: "person", id: "0", text, ...(pictures.length ? { pictures } : {}) }] : []),
    ];
  };

  /**
   * What one run of a turn said since it was last read, a page at a time. False where no more may wait for the address.
   * @param {ReturnType<typeof createOutbox>} box @param {ChatMark} mark @param {any} row @param {string} run @param {any} meta
   */
  const readRun = async (box, mark, row, run, meta) => {
    const m = (mark.runs[run] ||= { upTo: 0 });
    /** The person's notes in the run, by id. @type {Map<string, any> | null} */
    let notes = null;
    const noteOf = (/** @type {string} */ id) => {
      if (!notes) {
        notes = new Map();
        for (const e of /** @type {any[]} */ (runs.events(run, { types: ["steer", "steer-edit"], limit: 50_000 })?.events || []))
          if (e.type === "steer" && e.kind === "note" && typedByDeveloper(e)) notes.set(String(e.id), { text: e.text, images: e.images });
          else if (e.type === "steer-edit" && notes.has(String(e.id))) notes.get(String(e.id)).text = e.text;
      }
      return notes.get(id) || null;
    };
    while (!m.ended && !m.lost) {
      if (box.full) return false;
      const page = runs.events(run, { since: m.upTo, limit: PAGE, types: [...COPY_EVENTS] });
      if (!page || page.gap) {
        m.lost = true;
        await tell(box, row.chat, [], mark);
        break;
      }
      const items = m.begun ? [] : opening(row, run, row.requestIds.map(String));
      m.begun = true;
      const where = { chat: row.chat, turn: row.n, run };
      for (const e of /** @type {any[]} */ (page.events)) {
        for (const x of runItems(e, noteOf)) {
          items.push({ ...x, ...where, at: e.ts });
          if (x.type === "agent" && x.id) {
            if (x.state === "running") mark.agents[x.id] = { turn: row.n, run };
            else delete mark.agents[x.id];
          }
        }
        m.upTo = e.n;
        if (e.type === "run-end") m.ended = true;
      }
      const last = page.events.length < PAGE;
      // Its log let go of with no end in it: the run's own word of how it ended.
      if (last && !m.ended && meta.endedAt != null) {
        items.push({ type: "turn", ...where, state: String(meta.status === "unknown" ? "aborted" : meta.status || "done") });
        m.ended = true;
      }
      if (items.length || m.ended) await tell(box, row.chat, items, mark);
      if (last) break;
    }
    return true;
  };

  /**
   * A turn whose log is gone, or that had none, told from the chat itself, whole and under a run of its own.
   * @param {ReturnType<typeof createOutbox>} box @param {ChatMark} mark @param {any} row
   */
  const readCopy = async (box, mark, row) => {
    const t = transcript(row.chat, { ns: [row.n], work: true }).turns[0];
    if (!t) return;
    const [copy] = chatCopy([t], (p) => kept([p])[0]?.ref || null);
    const run = `copy-${randomBytes(6).toString("base64url")}`;
    const where = { chat: row.chat, turn: row.n, run };
    const items = [
      ...opening(row, run, [run]),
      ...copy.parts.map((p, i) => ({ id: String(i), ...p, ...where, at: row.endedAt ?? row.startedAt })),
      { type: "turn", ...where, state: t.final ? "done" : t.failed ? "failed" : "aborted" },
    ];
    for (const id of row.requestIds) delete mark.runs[id];
    mark.runs[`copy:${row.n}`] = { upTo: 0, ended: true, count: row.requestIds.length, at: row.startedAt };
    await tell(box, row.chat, items, mark);
  };

  /**
   * What a turn said since it was last read, by every run it was made in. → "full" where no more may wait for the
   * address, "over" once it is told to its end, else "open".
   * @param {ReturnType<typeof createOutbox>} box @param {ChatMark} mark @param {any} row @param {boolean} newest
   */
  const readTurn = async (box, mark, row, newest) => {
    const ids = row.requestIds.map(String);
    const copied = mark.runs[`copy:${row.n}`];
    if (copied?.count === ids.length && copied.at === row.startedAt) return "over";
    let lost = true;
    let open = false;
    for (const id of ids) {
      const meta = runs.getRun(id);
      if (!mark.runs[id]?.ended && meta && TURN_RUNS.has(meta.kind) && !(await readRun(box, mark, row, id, meta))) return "full";
      const m = mark.runs[id];
      lost = !m || !!m.lost;
      open = !!m && !m.ended && meta?.endedAt == null && !!meta;
    }
    if (!lost) return open ? "open" : "over";
    if (open || (newest && row.endedAt == null)) return "open";
    if (box.full) return "full";
    await readCopy(box, mark, row);
    return "over";
  };

  /** The sub-agents told as running that ended after the turn that sent them. @param {ChatMark} mark @param {string} chat */
  const agentsOver = (mark, chat) =>
    Object.entries(mark.agents).flatMap(([id, at]) => {
      if (mark.runs[at.run] && !mark.runs[at.run].ended) return [];
      const sa = agent(chat, id);
      if (sa?.status === "running") return [];
      const x = sa?.exchanges?.at(-1);
      delete mark.agents[id];
      return [{ type: "agent", id, chat, turn: at.turn, run: at.run, state: String(x?.status || "stopped"), ...(x?.endedAt && x.startedAt ? { ms: x.endedAt - x.startedAt } : {}), ...(x?.spentUsd != null ? { usd: Number(x.spentUsd) || 0 } : {}), ...(x?.report ? { report: String(x.report) } : {}) }];
    });

  /**
   * How far a chat was told, held to the archive as it is: an older copy of it put back lacks the last turns told, and
   * turns of the same numbers may have been made since. Told again from the last one both hold.
   * @param {ChatMark} mark @param {string} chat
   */
  const heldTo = (mark, chat) => {
    const a = archive();
    if (!mark.told || a.getTurns(chat, { from: mark.told, to: mark.told })[0]?.started_at === mark.toldAt) return;
    const both = a.turnOutline(chat).filter((/** @type {any} */ t) => t.n < mark.told && t.startedAt < mark.toldAt).at(-1);
    Object.assign(mark, { told: both?.n ?? 0, toldAt: both?.startedAt ?? 0 });
  };

  /** A chat's news, told; false where some of it waits for room. @param {string} chat @param {boolean} whole */
  const read = async (chat, whole) => {
    const box = /** @type {ReturnType<typeof createOutbox>} */ (out);
    const a = archive();
    /** @type {ChatMark | undefined} */
    const was = box.marks.get(`chat:${chat}`);
    const head = a.chainHead(chat);
    if (!head) {
      // Not there and never deleted: an older copy of the archive, from before the chat, was put back.
      if (was) await tell(box, chat, a.wasDeleted(chat) ? [{ type: "deleted", chat, visitor: was.visitor }] : [], null);
      return true;
    }
    if (visitorOf(a, chat) === UNREAD_VISITOR) throw new Error("whose chat it is could not be read");
    const visitor = told(chat, head.kind);
    if (visitor === null) return true;
    /** @type {ChatMark} */
    const mark = was ? structuredClone(was) : { title: "", visitor, turns: 0, undone: [], spent: "", told: 0, toldAt: 0, runs: {}, agents: {} };
    if (was) heldTo(mark, chat);
    else {
      const since = box.marks.get(visitor ? "since" : "own");
      for (const t of a.turnOutline(chat)) if (t.endedAt != null && t.endedAt < since) Object.assign(mark, { told: t.n, toldAt: t.startedAt });
    }
    const undone = whole || !was ? ranges(a.rewoundOf(chat).map((/** @type {any} */ t) => t.n)) : mark.undone;
    const chain = { title: head.title || "", visitor, turns: Number(head.turns) || 0, undone };
    if (!was || JSON.stringify(chain) !== JSON.stringify({ title: was.title, visitor: was.visitor, turns: was.turns, undone: was.undone })) {
      Object.assign(mark, chain);
      await tell(box, chat, [{ type: "chat", chat, ...chain }], mark);
    }
    const rows = a.turnBodies(chat, { after: mark.told });
    for (const row of rows) {
      row.chat = chat;
      const at = await readTurn(box, mark, row, row === rows.at(-1));
      if (at === "full") return false;
      if (at === "open" || row === rows.at(-1)) continue;
      // Told to its end, with a later turn after it: nothing more comes of it.
      if (rows[rows.indexOf(row) - 1]?.n > mark.told) continue;
      Object.assign(mark, { told: row.n, toldAt: row.startedAt });
      for (const id of [...row.requestIds, `copy:${row.n}`]) delete mark.runs[id];
      await tell(box, chat, [], mark);
    }
    const over = agentsOver(mark, chat);
    if (over.length) await tell(box, chat, over, mark);
    if (!whole && was) return true;
    const cost = costOf(usageOf({ meta: a.metaOf(chat, ["spend"]) }));
    const spent = `${cost.requests}:${cost.usd}:${cost.listUsd}`;
    if (cost.requests > 0 && mark.spent !== spent) {
      mark.spent = spent;
      await tell(box, chat, [{ type: "cost", chat, ...cost }], mark);
    }
    return true;
  };

  /** The chats told of before, and those with news since the feed began that never were. */
  const lookThrough = () => {
    const box = /** @type {ReturnType<typeof createOutbox>} */ (out);
    for (const chat of chatsTold()) hear(chat, true);
    const since = Math.min(box.marks.get("since"), box.marks.get("own"));
    for (let offset = 0; ; offset += PAGE) {
      const page = archive().listChains({ archived: "include", limit: PAGE, offset });
      for (const c of page) if (c.last_at >= since) hear(String(c.id), true);
      if (page.length < PAGE || page.at(-1).last_at < since) return;
    }
  };

  const readAll = async () => {
    if (unlooked && out && ready()) {
      lookThrough();
      unlooked = 0;
    }
    while (news.size && out && ready()) {
      const [[chat, whole]] = news;
      news.delete(chat);
      try {
        if (!out.full && (await read(chat, whole))) continue;
      } catch (/** @type {any} */ e) {
        if (!out || !ready()) return;
        log("warn", `the feed: what ${chat} says could not be read (${e?.message || e}); it is tried again`);
      }
      news.set(chat, whole || news.get(chat) === true);
      return later(retryMs);
    }
    if (!news.size) newsSince = 0;
  };
  /** @param {number} ms */
  function later(ms) {
    if (timer || !out) return;
    timer = setTimeout(() => {
      timer = null;
      going ||= readAll()
        .catch((/** @type {any} */ e) => {
          log("warn", `the feed: the chats could not be looked through (${e?.message || e}); it is tried again`);
          later(retryMs);
        })
        .finally(() => {
          going = null;
          if (news.size || unlooked) later(gatherMs);
        });
    }, ms);
    timer.unref?.();
  }
  /** @param {string} chat @param {boolean} whole */
  function hear(chat, whole) {
    news.set(chat, whole || news.get(chat) === true);
    newsSince ||= now();
    later(gatherMs);
  }

  /** @param {any} p @param {{ topic: string }} entry */
  const onNews = (p, { topic }) => {
    if (topic.startsWith("run:")) {
      if (!TELLS.has(p?.type)) return;
      const run = runs.getRun(topic.slice(4));
      if (run && TURN_RUNS.has(run.kind) && run.meta?.chain) hear(String(run.meta.chain), false);
    } else if (topic === "turns" || topic === "settings" || topic === "spend" || (topic === "subagents" && p?.type === "subagent")) {
      if (p?.chainId) hear(String(p.chainId), topic !== "subagents");
      else if (p?.type === "sessions-moved") for (const chat of p.chainIds || chatsTold()) hear(String(chat), true);
    }
  };
  const chatsTold = () => [...(out?.marks.keys() || [])].flatMap((k) => (k.startsWith("chat:") ? [k.slice(5)] : []));

  /**
   * The feed's file made this address's: what waits for a website of another origin is let go of, and what waits of the
   * person's own chats where the feed is its visitors' alone now. @param {ReturnType<typeof createOutbox>} box
   * @param {import("../services/embed.js").EmbedFeed} feed
   */
  const claim = async (box, feed) => {
    const here = { origin: new URL(feed.url).origin, all: feed.all };
    const was = box.marks.get("to");
    const at = now();
    if (!was || was.origin !== here.origin) return box.drop(() => false, { ...Object.fromEntries([...box.marks.keys()].map((k) => [k, null])), to: here, since: at, own: at });
    if (was.all === here.all) return;
    if (here.all) return box.put([], { to: here, own: at });
    const own = new Set([...box.marks].flatMap(([k, m]) => (k.startsWith("chat:") && !m.visitor ? [k] : [])));
    return box.drop((item) => (item.visitor === undefined ? box.marks.has(`chat:${item.chat}`) && !own.has(`chat:${item.chat}`) : item.visitor !== ""), { to: here, ...Object.fromEntries([...own].map((k) => [k, null])) });
  };

  const quiet = () => {
    stopHearing?.();
    stopHearing = null;
    if (timer) clearTimeout(timer);
    timer = null;
  };
  /** The feed off, all it heard of on the drive. */
  const end = async () => {
    quiet();
    await going?.catch(() => {});
    if (out && ready()) await readAll().catch(() => {});
    quiet();
    const box = out;
    out = null;
    news.clear();
    newsSince = 0;
    await box?.close();
  };
  /** @param {import("../services/embed.js").EmbedFeed | null} next */
  const set = async (next) => {
    if (out && next && to && to.all === next.all && new URL(to.url).origin === new URL(next.url).origin) {
      to = next;
      out.kick();
      return;
    }
    if (out) await end();
    to = next;
    if (!next) return;
    const opened = createOutbox({ file: join(/** @type {string} */ (dataDir), "feed.jsonl"), send: post, bare, log, now, ...box });
    try {
      await claim(opened, next);
    } catch (e) {
      await opened.close();
      throw e;
    }
    out = opened;
    unlooked = now();
    stopHearing = events.subscribe("*", onNews);
    later(gatherMs);
    out.kick();
  };
  /** Each change of its settings, one after another. @type {Promise<void>} */
  let changes = Promise.resolve();
  let shut = false;
  /** @param {import("../services/embed.js").EmbedFeed | null} feed @returns {Promise<void>} */
  const apply = (feed) => {
    if (again) clearTimeout(again);
    again = null;
    changes = changes
      .then(() => set(dataDir ? feed : null))
      .then(() => void (failed = null))
      .catch((/** @type {any} */ e) => {
        const why = String(e?.message || e);
        if (!failed) log("error", `the feed to the website could not begin (${why}); it is tried again until it does`);
        failed = { since: failed?.since ?? now(), why };
        if (again) clearTimeout(again);
        again = shut ? null : setTimeout(() => void apply(feed), retryMs);
        again?.unref?.();
      });
    return changes;
  };

  return {
    /** The feed as the settings have it: begun, told another address, or off. */
    apply,
    /** Whether the feed tells of a chat. @param {string} chat */
    tells(chat) {
      const head = to ? archive()?.chainHead(chat) : null;
      return !!head && told(chat, head.kind) !== null;
    },
    /** What waits to be told or taken, and since when: null for nothing. */
    waits() {
      if (failed) return { waiting: 0, ...failed };
      if (!out) return null;
      const { waiting, since, why } = out.state();
      return waiting || news.size || going || unlooked ? { waiting, since: since ?? (newsSince || unlooked || now()), why } : null;
    },
    /** Off at once, nothing more kept of it: the data folder is another machine's. */
    abandon() {
      shut = true;
      quiet();
      if (again) clearTimeout(again);
      const box = out;
      out = null;
      return box?.close();
    },
    close() {
      shut = true;
      if (again) clearTimeout(again);
      return (changes = changes.then(end, end));
    },
  };
}
