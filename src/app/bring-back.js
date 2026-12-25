// @ts-check
// What changed in a project on the machine its chat went on on, brought back into the project here (Bring back changes):
// the chat stays there. What changed since is read there and fetched beside the project here, by the lists both machines
// kept as it went (services/move/kept-list.js); the person sees it, says which where both changed a file, and it is put
// in place (services/move/put-in-place.js). What stood here is kept, so all of it can be taken back until the next one,
// or for a month. A state is on the disk before it is acted on: one cut while it put files goes on at the next start.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { linesIn } from "../adapters/git/line-ends.js";
import { MOVE_WIRE, ROWS_PAGE, copyFailure, isTransfer, isWirePath, noRoom } from "../core/move-wire.js";
import { removeTree } from "../files/remove-tree.js";
import { open as unseal, seal } from "../services/config/secrets.js";
import { farEnd } from "../services/move/far-side.js";
import { keptFile, openKept } from "../services/move/kept-list.js";
import { linesOwned } from "./own-lines.js";

/** How often a bring's progress is told, at most. */
const TOLD_MS = 500;
/** How long the other machine may take to say it lets go of its part. */
const OVER_MS = 5000;
/** How long what stood here is kept for the person to take a bring back. */
const KEPT_MS = 30 * 86_400_000;
/** The largest text two changes are made one in. */
const TEXT_MOST = 1024 * 1024;

/**
 * `reading`: what changed there is read and fetched; `asked`: the person looks at it; `putting`, `done`; `undoing`, `undone`.
 * @typedef {"reading" | "asked" | "putting" | "done" | "undoing" | "undone" | "failed"} BringState
 * @typedef {import("../services/move/far-side.js").Way} Way
 * @typedef {{ role: "back", transfer: string, of: string, chat: string, state: BringState, at: number, from: { id: string, name: string }, ways: Way[], ticket: string,
 *   staged: string[], sheet: any, outcome: any, error?: { code: string, words: string, files?: any[], more?: number } | null }} Bringing
 *   `transfer`: this bring's own id; `of`: the move's; `staged`: the folders what came waits in, beside the project
 * @typedef {{ b: Bringing, stop: AbortController | null, ended: Promise<void>, progress: any, link: { up: boolean, why: string } | null, toldAt: number }} Bring
 */

/** @param {number} status @param {string} error @param {Record<string, any>} [extra] */
const refusal = (status, error, extra = {}) => Object.assign(new Error(error), { status, extra });

/**
 * @param {{ dataDir: string, copiers: import("../services/move/copiers.js").Copiers, records: ReturnType<typeof import("../services/move/records.js").createMoveRecords<Bringing>>,
 *   owners: import("../services/chat-owner.js").ChatOwners, git: { fileAt: (folder: string, commit: string, path: string) => Promise<Buffer | null>, mergeFile: typeof import("../adapters/git/worktree.js").mergeFile },
 *   ticketAt: (o: { machine: string, transfer: string, role: "source" }) => Promise<{ to: { id: string, name: string }, ways: Way[], ticket: string }>,
 *   key: () => Buffer, returning?: (of: string) => boolean, told?: (bring: any) => void, now?: () => number, log?: (level: string, line: string) => void }} o
 *   `ticketAt`: a ticket opened there by the access this Filament keeps (move-places.js); `returning`: whether the chat is on its way back with its project (project-return.js); `told`: a bring that went on, as the page shows it
 */
export function createBringBack({ dataDir, copiers, records, owners, git, ticketAt, key, returning = () => false, told = () => {}, now = Date.now, log = () => {} }) {
  /** The one under way for each move, or shown to the person. @type {Map<string, Bring>} */
  const under = new Map();
  /** The last one put for each, which can be taken back. @type {Map<string, Bring>} */
  const last = new Map();
  let stopping = false;

  /** @param {Bring | undefined} m */
  const view = (m) => (m ? { bring: m.b.transfer, of: m.b.of, state: m.b.state, at: m.b.at, from: m.b.from, sheet: m.b.sheet, outcome: m.b.outcome, progress: m.progress, link: m.link, error: m.b.error ?? null } : null);
  const both = (/** @type {string} */ of) => ({ of, now: view(under.get(of)), last: view(last.get(of)) });
  /** @param {Bring} m @param {boolean} [atOnce] */
  const tell = (m, atOnce = false) => {
    if (!atOnce && now() - m.toldAt < TOLD_MS) return;
    m.toldAt = now();
    told({ chat: m.b.chat, ...both(m.b.of) });
  };
  /** @param {Bring} m @param {BringState} state @param {Partial<Bringing>} [more] */
  const set = (m, state, more = {}) => {
    const next = { ...m.b, error: null, ...more, state };
    records.write(next.transfer, next);
    Object.assign(m.b, next);
    tell(m, true);
  };
  /** @param {Bringing} b @returns {Bring} */
  const kept = (b) => ({ b, stop: null, ended: Promise.resolve(), progress: null, link: null, toldAt: 0 });
  const call = async (/** @type {Bring} */ m, /** @type {string} */ op, /** @type {any} */ o = {}) => (await copiers.call(m.b.transfer, { op, ...o })).head;
  /** @param {Bring} m @param {boolean} up @param {string} why */
  const linked = (m, up, why) => {
    m.link = up ? null : { up, why };
    tell(m, true);
  };
  /** The other machine's part, asked. @param {Bring} m @param {AbortSignal} signal */
  const farOf = (m, signal) => {
    const far = farEnd({ ways: m.b.ways, machine: m.b.from.id, transfer: m.b.transfer, ticket: unseal(m.b.ticket, key()), signal, onLink: (up, why) => linked(m, up, why) });
    return async (/** @type {any} */ head) => (await far(head)).head;
  };
  /** What was fetched and all that is kept of a bring gone. @param {Bring} m */
  const dropped = async ({ b }) => {
    await copiers.shut(b.transfer);
    for (const at of b.staged) await removeTree(at, { tries: 5, delayMs: 200 });
    await copiers.drop(b.transfer);
  };
  const letGo = (/** @type {Bring} */ m) => dropped(m).catch((e) => log("info", `[move] what was kept of a bring that is over goes at the next start (${e?.message || e})`));

  /** What a bring does, one thing at a time; how it ends otherwise than well is said on it. @param {Bring} m @param {(signal: AbortSignal) => Promise<any>} what */
  const work = (m, what) => {
    const stop = new AbortController();
    Object.assign(m, { stop, link: null });
    m.ended = what(stop.signal)
      .catch((/** @type {any} */ e) => {
        if (stopping || stop.signal.aborted) return;
        const words = noRoom(e) ? "this machine's drive is full: make room on it, and try again" : String(e?.message || e);
        m.progress = null;
        log("warn", `[move] what changed on ${m.b.from.name} was not brought back: ${words}`);
        // What was begun of the putting is in its journal: it can go on, or be taken back.
        const state = m.b.state === "putting" ? "putting" : m.b.state === "undoing" ? "undoing" : "failed";
        const error = { code: String(e?.code || "FAILED"), words, ...(e?.files?.length ? { files: e.files, more: e.more || 0 } : {}) };
        try {
          set(m, state, { error });
        } catch {
          Object.assign(m.b, { state, error });
          tell(m, true);
        }
      })
      .finally(() => void (m.stop = null));
  };

  /** What changed there read, fetched beside the project here, and weighed. @param {Bring} m @param {AbortSignal} signal */
  async function reading(m, signal) {
    const { b } = m;
    const file = keptFile(dataDir, b.of);
    const list = openKept(file);
    try {
      const facts = list.facts();
      for (const folder of Object.values(facts.roots)) if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) throw copyFailure(`the project is not at ${folder} any more: what changed can be brought back once it stands there again`, "NO_ROOT");
      const far = farOf(m, signal);
      const there = await far({ op: "changes", of: b.of, take: facts.take ?? [], works: facts.works ?? [], marks: facts.marks, heads: facts.heads ?? {} });
      if (there.wire !== MOVE_WIRE) throw copyFailure(`${b.from.name} runs another version of Filament: update the older of the two`, "UPDATE");
      if (there.machine.id !== b.from.id) throw copyFailure(`another machine answers at ${b.from.name}'s address: ${there.machine.name}`, "ANOTHER");
      // What was brought before, or not wanted: how it stood there then, for what changed after alone to come.
      for (let after = "", start = true; ; start = false) {
        const rows = list.brought(after, ROWS_PAGE);
        if (rows.length || start) await far({ op: "known", start, rows: rows.map((r) => [r.path, r.kind, r.size, r.mtime, r.mode, r.target, r.sha ? Buffer.from(r.sha).toString("hex") : null]) });
        if (rows.length < ROWS_PAGE) break;
        after = rows[rows.length - 1].path;
      }
      const roots = Object.fromEntries(Object.entries(readOf(facts)).map(([k, final]) => [k, { at: besideOf(final, b.transfer), final, lend: [final] }]));
      // Named first: what is made after is known for this bring's, whenever this Filament stops.
      set(m, "reading", { staged: Object.values(roots).map((r) => r.at) });
      const own = copiers.folderOf(b.transfer);
      await copiers.open(b.transfer, { role: "landing", what: { roots, into: { roots: readOf(facts), kept: file, was: join(own, "was"), marks: facts.marks } } });
      const copied = await copiers.run(b.transfer, { ways: b.ways, machine: b.from.id, ticket: unseal(b.ticket, key()) }, {
        signal,
        onProgress: (p) => {
          m.progress = p;
          tell(m);
        },
        onLink: (up, why) => linked(m, up, why),
      });
      if (!copied.settled) throw copyFailure(`files keep changing on ${b.from.name}: wait until the chat there rests, and try again`, "MOVING", copied.moving.map((path) => ({ path, why: "changed as it was read" })));
      const read = await far({ op: "summary" });
      await linesOwned((op, o) => call(m, op, o), Object.entries(there.lines ?? {}).flatMap(([wire, lines]) => {
        const [k, ...rest] = wire.split("/");
        const folder = facts.roots[k] && isWirePath(`${wire}/.git`) && join(facts.roots[k], ...rest);
        return folder && existsSync(folder) ? [{ wire, folder, lines }] : [];
      }), signal);
      for (let after = ""; after != null; ) {
        signal.throwIfAborted();
        after = (await call(m, "weigh", { after })).after;
      }
      await merging(m, facts, join(own, "merged"), signal);
      signal.throwIfAborted();
      m.progress = null;
      set(m, "asked", {
        sheet: {
          plan: await call(m, "plan"), folders: Object.values(facts.roots), system: there.system, commits: there.commits, at: facts.at,
          // What stays there and is no program's to make again; and what could not come.
          secrets: read.stays.filter((/** @type {any} */ s) => s.kind === "secret").map((/** @type {any} */ s) => s.path),
          troubles: read.troubles, troublesMore: read.troublesMore,
        },
      });
      await over(m);
    } finally {
      list.close();
    }
  }
  /** That machine let go of its part: it keeps nothing of a bring but what the chat's own project is. @param {Bring} m */
  const over = (m) => farOf(m, AbortSignal.timeout(OVER_MS))({ op: "over" }).catch(() => {});

  /**
   * Texts both changed, in different places, made one: by the text both changed from, where git here still has it as it
   * went. @param {Bring} m @param {import("../services/move/kept-list.js").KeptFacts} facts @param {string} folder @param {AbortSignal} signal
   */
  async function merging(m, facts, folder, signal) {
    const trees = Object.keys(facts.heads ?? {}).sort((a, b) => b.length - a.length);
    if (!trees.length) return;
    let n = 0;
    for (let after = "", first = true; first || after; first = false) {
      const { files, next } = await call(m, "texts", { after, most: TEXT_MOST });
      for (const f of files) {
        signal.throwIfAborted();
        const tree = trees.find((t) => f.path.startsWith(`${t}/`));
        if (!tree) continue;
        const [k, ...rest] = tree.split("/");
        const was = await git.fileAt(join(facts.roots[k], ...rest), String(facts.heads?.[tree]), f.path.slice(tree.length + 1));
        if (!was || createHash("sha256").update(was).digest("hex") !== f.sha) continue;
        const made = await git.mergeFile(readFileSync(f.here), was, readFileSync(f.there), { signal });
        if (!made.ok || made.overlaps) continue;
        mkdirSync(folder, { recursive: true });
        const at = join(folder, String(++n));
        writeFileSync(at, made.out);
        await call(m, "merged", { path: f.path, file: at });
      }
      after = next;
    }
  }

  /** The files put, or taken back, to the end of it. @param {Bring} m @param {"settle" | "undo"} op @param {AbortSignal} signal */
  const through = async (m, op, signal) => {
    for (;;) {
      signal.throwIfAborted();
      const { more } = await call(m, op);
      const plan = await call(m, "plan");
      if (!more) return plan;
      m.progress = { phase: op, done: (op === "undo" ? plan.states.back : plan.states.put) ?? 0 };
      tell(m);
    }
  };
  /** @param {Bring} m @param {AbortSignal} signal */
  async function putting(m, signal) {
    const plan = await through(m, "settle", signal);
    m.progress = null;
    const before = last.get(m.b.of);
    // Put, it is the one that can be taken back; the one before it cannot any more.
    set(m, "done", { at: now(), ticket: "", outcome: { files: plan.states.put ?? 0, merged: plan.merged, waits: plan.open.wait ?? 0, left: plan.left } });
    if (under.get(m.b.of) === m) under.delete(m.b.of);
    last.set(m.b.of, m);
    tell(m, true);
    if (before) await letGo(before);
    for (const at of m.b.staged) await removeTree(at, { tries: 5, delayMs: 200 }).catch((e) => log("info", `[move] ${at} goes at the next start (${e?.message || e})`));
    log("info", `[move] ${plan.states.put ?? 0} files that changed on ${m.b.from.name} were brought back`);
  }
  /** @param {Bring} m @param {AbortSignal} signal */
  async function undoing(m, signal) {
    const plan = await through(m, "undo", signal);
    m.progress = null;
    set(m, "undone", { at: now(), outcome: { ...m.b.outcome, back: plan.states.back ?? 0, left: plan.left, ...(plan.left.length ? { was: join(copiers.folderOf(m.b.transfer), "was") } : {}) } });
  }

  /** @param {string} of */
  const givenOf = (of) => {
    const o = isTransfer(of) ? owners.get(of) : null;
    if (o?.standing !== "given") throw refusal(404, "no chat went on on another machine by that move");
    return o;
  };
  /** One whose files stand here half way goes on to its end, or back: what the chat brings home waits for that. @param {string} of @param {Bring} m */
  const alone = (of, m) => {
    if (!["putting", "undoing"].includes(m.b.state) && returning(of)) throw refusal(409, "the chat is on its way back here, with what changed there: nothing is brought or taken back until it is here, or its move is cancelled");
  };
  /** The one the person looks at, by its id: what they press is said of that one alone. @param {string} of @param {any} bring */
  const shown = (of, bring) => {
    const m = under.get(of);
    if (!m || m.b.transfer !== bring) throw refusal(409, "that is not what stands on this sheet now: look at it again", { changed: true });
    return m;
  };

  return {
    /** How the bring of a move stands, and the last one that was put. @param {string} of */
    get: (of) => both(of),
    /** A page of the files it lists (put-in-place.js `page`). @param {string} of @param {{ bring: string, of: string, after?: string }} o */
    page: (of, { bring, of: which, after = "" }) => call(shown(of, bring), "page", { of: which, after }),

    /**
     * What changed there read anew, by a ticket the person opened there for `bring`, else one this Filament opens there.
     * Answers at once; what it finds is told, and read by `get`. @param {string} of @param {{ bring: string, ways?: Way[], ticket?: string }} o
     */
    async look(of, { bring, ways, ticket }) {
      const o = givenOf(of);
      if (!isTransfer(bring) || bring === of) throw refusal(400, "bring is required: 32 hexadecimal digits of its own");
      const had = under.get(of);
      if (had && ["putting", "undoing"].includes(had.b.state)) throw refusal(409, "changes are being put in place already");
      if (last.get(of)?.b.state === "undoing") throw refusal(409, "the last changes are being taken back: a moment");
      const way = ticket && ways?.length ? { ways, ticket } : await ticketAt({ machine: o.other.id, transfer: bring, role: "source" });
      if (under.get(of) !== had) throw refusal(409, "it is being looked at already");
      const m = kept({
        role: "back", transfer: bring, of, chat: o.chats[0], state: "reading", at: now(), from: { id: o.other.id, name: o.other.name },
        ways: way.ways.map((w) => ({ url: w.url, fingerprint: w.fingerprint ?? null })), ticket: seal(way.ticket, key()), staged: [], sheet: null, outcome: null,
      });
      under.set(of, m);
      had?.stop?.abort(copyFailure("it was looked at again", "STOPPED"));
      work(m, async (signal) => {
        if (had) {
          await had.ended;
          await letGo(had);
        }
        set(m, "reading");
        await reading(m, signal);
      });
      return both(of);
    },
    /** Which of a file both changed: one, or all of them. @param {string} of @param {{ bring: string, path?: string, act: import("../services/move/put-in-place.js").Choice }} o */
    async choose(of, { bring, path, act }) {
      const m = shown(of, bring);
      if (m.b.state !== "asked") throw refusal(409, "it is being put in place already");
      await call(m, "choose", { ...(path ? { path } : {}), act });
      set(m, "asked", { sheet: { ...m.b.sheet, plan: await call(m, "plan") } });
      return both(of);
    },
    /** The person's yes: what is listed put in place, or gone on with where it stopped. @param {string} of @param {{ bring: string }} o */
    put(of, { bring }) {
      const m = shown(of, bring);
      alone(of, m);
      if (m.b.state === "asked" || (m.b.state === "putting" && m.b.error && !m.stop)) {
        set(m, "putting");
        work(m, (signal) => putting(m, signal));
      }
      return both(of);
    },
    /** The last one taken back, but for what changed here since. @param {string} of @param {{ bring: string }} o */
    undo(of, { bring }) {
      const m = [last.get(of), under.get(of)].find((x) => x?.b.transfer === bring);
      if (!m || m.stop || !(m.b.state === "done" || (m.b.error && ["putting", "undoing"].includes(m.b.state)))) throw refusal(409, "there is nothing of it to take back any more");
      if (under.has(of) && under.get(of) !== m) throw refusal(409, "close what is listed now first");
      alone(of, m);
      under.delete(of);
      last.set(of, m);
      set(m, "undoing");
      work(m, (signal) => undoing(m, signal));
      return both(of);
    },
    /** The sheet closed: nothing was changed, and what was fetched goes. @param {string} of @param {{ bring: string }} o */
    async cancel(of, { bring }) {
      const m = under.get(of);
      if (!m || m.b.transfer !== bring) return both(of);
      if (m.b.state === "putting") throw refusal(409, "it is being put in place already");
      under.delete(of);
      const read = m.b.state === "reading" || m.b.state === "failed";
      m.stop?.abort(copyFailure("it was closed", "STOPPED"));
      await m.ended;
      tell(m, true);
      if (read) void over(m);
      await letGo(m);
      return both(of);
    },

    /** As Filament starts: one cut as it put files goes on, the last ones can be taken back still, and the rest goes. */
    start() {
      for (const t of records.transfers()) {
        const b = records.read(t);
        if (!b) continue;
        const m = kept(b);
        const stands = owners.get(b.of)?.standing === "given";
        if (b.state === "putting") {
          under.set(b.of, m);
          work(m, (signal) => putting(m, signal));
        } else if (b.state === "undoing") {
          last.set(b.of, m);
          work(m, (signal) => undoing(m, signal));
        } else if (stands && (b.state === "done" || b.state === "undone") && now() - b.at < KEPT_MS && !((last.get(b.of)?.b.at ?? 0) > b.at)) {
          const older = last.get(b.of);
          last.set(b.of, m);
          if (older) void letGo(older);
        } else void letGo(m);
      }
    },
    /** Whether what changed is being put in the project of a move, or taken back. @param {string} of */
    busy: (of) => [under.get(of), last.get(of)].some((m) => m && ["putting", "undoing"].includes(m.b.state)),
    /** The chat of a move came back, and its project with it: nothing is brought by that move any more, nor taken back. @param {string} of */
    async over(of) {
      const all = [under.get(of), last.get(of)].filter((m) => m != null);
      under.delete(of);
      last.delete(of);
      for (const m of all) m.stop?.abort(copyFailure("the chat came back", "STOPPED"));
      await Promise.all(all.map(async (m) => {
        await m.ended;
        tell(m, true);
        await letGo(m);
      }));
    },
    async stop() {
      stopping = true;
      const all = [...under.values(), ...last.values()];
      for (const m of all) m.stop?.abort(copyFailure("Filament is stopping", "ENDED"));
      await Promise.all(all.map((m) => m.ended));
    },
  };
}

/** @typedef {ReturnType<typeof createBringBack>} BringBack */

/** Where what comes for a folder waits: beside it, so it takes its place by a rename. @param {string} final @param {string} transfer */
const besideOf = (final, transfer) => join(dirname(final), `.${basename(final)}.filament-bringing-${transfer.slice(0, 8)}`);

/** The folders of a project a list has something of. @param {import("../services/move/kept-list.js").KeptFacts} facts */
const readOf = ({ roots, none = [] }) => Object.fromEntries(Object.entries(roots).filter(([k]) => !none.includes(k)));

/**
 * What the machine the chat is on answers of it, under a ticket for its files (services/move/index.js `answer`).
 * @param {{ dataDir: string, copiers: import("../services/move/copiers.js").Copiers, machine: () => { id: string, name: string }, system: () => string,
 *   commitsSince: (folder: string, commit: string) => Promise<number | null>, ended: (transfer: string, step: string) => void }} o  `ended`: a transfer is over, by which step
 * @returns {Record<string, import("../services/move/index.js").Step>}
 */
export const bringSteps = ({ dataDir, copiers, machine, system, commitsSince, ended }) => ({
  /** What changed here since the project came, made ready to be read. `heads`: the commit each repository was on then. */
  changes: async (ticket, head) => {
    const file = keptFile(dataDir, String(head.of));
    const list = openKept(file);
    const roots = readOf(list.facts());
    list.close();
    const words = (/** @type {any} */ v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
    await copiers.open(ticket.transfer, { role: "source", what: { roots: Object.entries(roots).map(([k, path]) => ({ key: k, path })), since: { file, marks: head.marks === true }, take: words(head.take), works: words(head.works) } });
    let commits = 0;
    /** @type {Record<string, any>} */
    const lines = {};
    for (const [tree, commit] of Object.entries(head.heads || {})) {
      const [k, ...rest] = tree.split("/");
      if (!roots[k]) continue;
      const folder = join(roots[k], ...rest);
      commits += (await commitsSince(folder, String(commit))) ?? 0;
      if (existsSync(folder)) lines[tree] = await linesIn(folder);
    }
    const m = machine();
    return { wire: MOVE_WIRE, machine: { id: m.id, name: m.name }, system: system(), commits, lines };
  },
  /** The other machine has what it needs of it. */
  over: async (ticket) => {
    await copiers.drop(ticket.transfer);
    ended(ticket.transfer, "over");
    return {};
  },
});
