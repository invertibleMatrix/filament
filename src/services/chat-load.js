// @ts-check
// What each chat takes of this machine now, for the person to choose which one goes on elsewhere: the memory and the
// CPUs' time of the programs run for it — its commands, its coding agent's program, all they started —, by the system's
// own table of processes. In numbers alone, by the chats' ids: no program is named. Read when asked, never at rest.
//
// A coding agent may run one program for many chats. What that program started belongs to the chat whose turn ran on it
// when it was started, where that was one chat's alone, with all it started in turn; else it is said as shared by those
// it may belong to, and laid to none of them.

/** How long an answer stands: windows that ask at once share one reading. */
export const FRESH_MS = 1000;
/** How much later than it began a table may say a process did, beside the time its reading took: some know its age to the second alone. */
export const LATE_MS = 1500;
/** How old the last reading may be for what a program took of the CPUs since to be what it takes now. */
export const SINCE_MS = 60_000;
/** How long the programs are watched where no reading is that new. */
export const WATCH_MS = 1000;

/** @typedef {{ pid: number, ppid: number, startedAt: number, cpuMs?: number, memoryBytes?: number }} Proc  a process of the system's table */
/**
 * A program this Filament started: its process's id, when it began at the latest, and whose it is — one chat's
 * (`chat`), or a coding agent's, by the turns that ran on it (`turns`, one that runs now with no `to`; "" for no chat's).
 * @typedef {{ pid: number, at: number, chat?: string, turns?: readonly { chat: string, from: number, to?: number }[] }} Program
 */
/** @typedef {{ memoryBytes: number, cpuPercent: number, programs: number }} Taken  `cpuPercent`: of all the machine's CPUs together */
/**
 * The chat that takes the most first. `shared`: what more than one chat may have, or one and somebody else.
 * @typedef {{ at: number, chats: (Taken & { chat: string })[], shared: (Taken & { chats: string[] })[] }} ChatLoad
 */

/**
 * Whose each process is, by its id: the chats it may belong to, "" among them for nobody's. One that is not under a
 * program of Filament's is in none. A process made before the one its parent's id names is no child of it, and one made
 * after a program of Filament's has another's old id is not that program: the system gives a gone one's id anew. `late`:
 * how much later than it began the table may say a process did.
 * @param {readonly Proc[]} procs @param {readonly Program[]} programs @param {number} [late] @returns {Map<number, readonly string[]>}
 */
export function whose(procs, programs, late = LATE_MS) {
  const by = new Map(procs.map((p) => [p.pid, p]));
  /** @type {Map<number, Proc[]>} */
  const kids = new Map();
  for (const p of procs) {
    const parent = by.get(p.ppid);
    if (!parent || parent === p || p.startedAt < parent.startedAt) continue;
    const had = kids.get(p.ppid);
    if (had) had.push(p);
    else kids.set(p.ppid, [p]);
  }
  /** @type {Map<number, readonly string[]>} */
  const owners = new Map();
  for (const { pid, at, chat, turns = [] } of programs) {
    const root = by.get(pid);
    if (!root || root.startedAt > at + late) continue;
    /** Those of `all` a turn of whose ran as `p` was made; all of them where none did. @param {Proc} p @param {readonly string[]} all */
    const narrowed = (p, all) => {
      const then = new Set(turns.filter((t) => t.from <= p.startedAt && p.startedAt - late <= (t.to ?? Infinity)).map((t) => t.chat));
      const some = all.filter((c) => then.has(c));
      return some.length ? some : all;
    };
    /** @type {{ p: Proc, may: readonly string[] }[]} */
    const next = [{ p: root, may: chat != null ? [chat] : [...new Set(turns.map((t) => t.chat))] }];
    for (let at; (at = next.pop()); ) {
      if (owners.has(at.p.pid)) continue;
      owners.set(at.p.pid, at.may);
      for (const p of kids.get(at.p.pid) ?? []) next.push({ p, may: at.may.length > 1 ? narrowed(p, at.may) : at.may });
    }
  }
  return owners;
}

/**
 * @param {{ table: () => Promise<readonly Proc[]>, programs: () => readonly Program[], cpus: () => number, total: () => number, leadOf?: (chat: string) => string, now?: () => number, wait?: (ms: number) => Promise<void> }} o
 *   `table`: the processes that run now, none where they cannot be read; `programs`: those this Filament started; `total`: the machine's memory;
 *   `leadOf`: the chat a thread's share is counted with (core/threads.js `threadLead`), as it goes nowhere without it
 */
export function createChatLoad({ table, programs, cpus, total, leadOf = (chat) => chat, now = Date.now, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  /** @typedef {{ at: number, late: number, procs: readonly Proc[], by: Map<number, Proc> }} Reading  `late`: how much later than it began it may say a process did */
  /** @type {Reading | null} */
  let last = null;
  /** @type {{ at: number, load: ChatLoad | null } | null} */
  let said = null;
  /** @type {Promise<ChatLoad | null> | null} */
  let reading = null;

  /** The table, with how long its reading took; null where it says no figures, as one read another way may: it tells nothing of a chat. @returns {Promise<Reading | null>} */
  async function readTable() {
    const from = now();
    const procs = await table();
    const at = now();
    return procs.some((p) => p.memoryBytes) ? { at, late: LATE_MS + (at - from), procs, by: new Map(procs.map((p) => [p.pid, p])) } : null;
  }
  /** What a process takes of the CPUs, as a share of one: since the last reading; one that was not in it, since it began. @param {Reading} was @param {Reading} is @param {Proc} p */
  const busy = (was, is, p) => {
    const it = was.by.get(p.pid);
    // One process in both by its id and when it began, as far as either reading knows that.
    const had = it && Math.abs(it.startedAt - p.startedAt) <= Math.max(was.late, is.late) ? it : null;
    return Math.max(0, (p.cpuMs ?? 0) - (had?.cpuMs ?? 0)) / Math.max(had ? 1 : WATCH_MS, is.at - (had ? was.at : p.startedAt));
  };

  /** @returns {Promise<ChatLoad | null>} */
  async function look() {
    if (!programs().length) return { at: now(), chats: [], shared: [] };
    if (!last || now() - last.at > SINCE_MS) {
      last = await readTable();
      if (!last) return null;
      await wait(WATCH_MS);
    }
    const was = last;
    const mine = programs();
    const is = await readTable();
    if (!is) return null;
    const { at, procs } = is;
    const owners = whose(procs, mine, is.late);
    /** @type {Map<string, Taken & { chats: readonly string[] }>} */
    const sums = new Map();
    const count = Math.max(1, cpus());
    /** Each chat's lead, asked once a look. @type {Map<string, string>} */
    const leads = new Map();
    const led = (/** @type {string} */ chat) => leads.get(chat) ?? /** @type {string} */ (leads.set(chat, leadOf(chat)).get(chat));
    for (const p of procs) {
      const all = [...new Set((owners.get(p.pid) ?? []).map((c) => c && led(c)))];
      if (!all.some(Boolean)) continue;
      const key = [...all].sort().join("\n");
      const sum = sums.get(key) ?? { chats: all, memoryBytes: 0, cpuPercent: 0, programs: 0 };
      sum.memoryBytes += p.memoryBytes ?? 0;
      sum.cpuPercent += (busy(was, is, p) / count) * 100;
      sum.programs++;
      sums.set(key, sum);
    }
    last = is;
    const memory = Math.max(1, total());
    const most = (/** @type {Taken} */ x) => Math.max(x.cpuPercent / 100, x.memoryBytes / memory);
    const found = [...sums.values()].map((s) => ({ ...s, cpuPercent: Math.min(100, Math.round(s.cpuPercent * 10) / 10) })).sort((a, b) => most(b) - most(a));
    return {
      at,
      chats: found.filter((s) => s.chats.length === 1).map(({ chats: [chat], ...taken }) => ({ chat, ...taken })),
      shared: found.filter((s) => s.chats.length > 1).map(({ chats, ...taken }) => ({ chats: chats.filter(Boolean), ...taken })),
    };
  }

  return {
    /** What each takes now; null where this machine's processes cannot be read. @returns {Promise<ChatLoad | null>} */
    read() {
      if (said && now() - said.at < FRESH_MS) return Promise.resolve(said.load);
      return (reading ??= look()
        .then((load) => (said = { at: now(), load }).load)
        .finally(() => (reading = null)));
    },
  };
}
