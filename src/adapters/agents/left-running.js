// @ts-check
// What a coding agent left running when its turn was stopped (HarnessV4_Tasks B13). An agent that runs a command in a
// shell of its own is the only one that can end it, and one that does not — Cursor's CLI, seen live on 2026-10-11: a
// 90 s command ran to its end after the Stop, the turn 0.6 s over — leaves the developer's Stop half done.
// Filament holds the agent's process, so it can see what that process started while the stopped command ran. It reads
// that at the stop, before the agent hears its cancel: Cursor ends the shell it ran the command in and leaves what
// the shell started, which is nobody's child from then and could be told from no other process on the machine. Once
// the cancel is answered, what of it still runs is ended — only where it is surely the command's: the stopped command
// was the one thing the agent's process was doing then, in any session of it. Where the agent did other work
// meanwhile — another call of the turn's, another chat's turn on the same process — a process born then may be that
// work's (a server the agent put in the background), so nothing is ended and the turn says what still runs.
// The processes are read from the system's own table: Windows' through the type proc-tree.js has PowerShell compile
// (Get-CimInstance, which walks WMI, where that cannot run), elsewhere through ps.
import { execFile } from "node:child_process";
import { win32 } from "node:path";
import { TASKKILL_MS, endWindowsTrees } from "../tools/kill-tree.js";
import { windowsTable } from "../tools/proc-tree.js";

/**
 * A process of the system's table. `startedAt`: when it was created, by the machine's clock — to the millisecond on
 * Windows, late by under a second elsewhere (ps says a whole second's age). `cpuMs`, `memoryBytes`: the time it had of
 * the CPUs and the memory it holds, where the table says them.
 * @typedef {{ pid: number, ppid: number, startedAt: number, name: string, cpuMs?: number, memoryBytes?: number }} Proc
 */
/**
 * A process the stopped command started that still runs, its parent of then gone or older than the command: the top
 * of what is left. `under`: how many processes run under it now, its console hosts aside.
 * @typedef {{ pid: number, name: string, startedAt: number, under: number }} Left
 */

const WINDOWS_ROWS =
  'Get-CimInstance Win32_Process | ForEach-Object { if ($_.CreationDate) { "$($_.ProcessId) $($_.ParentProcessId) $(([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds()) $($_.Name)" } }';

/** Windows' rows, `pid ppid createdMs name`, as processes. @param {string} text @returns {Proc[]} */
export function readWindowsRows(text) {
  return String(text)
    .split(/\r?\n/)
    .map((l) => /^(\d+) (\d+) (\d+) (.+)$/.exec(l.trim()))
    .filter((m) => m != null)
    .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), startedAt: Number(m[3]), name: m[4] }));
}

/** ps's age of a process or its time of the CPUs, `[[dd-]hh:]mm:ss[.ss]`, in ms; null where it is none. A Mac's writes the point as its person's language does. @param {string} time */
function timeMs(time) {
  const m = /^(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec(time.replace(",", "."));
  return m ? (((Number(m[1] || 0) * 24 + Number(m[2] || 0)) * 60 + Number(m[3])) * 60 + Number(m[4])) * 1000 : null;
}

/** ps's rows, `pid ppid etime time rss comm`, as processes: each began its age before `now`. @param {string} text @param {number} now @returns {Proc[]} */
export function readPsRows(text, now) {
  /** @type {Proc[]} */
  const procs = [];
  for (const l of String(text).split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(\d+)\s+(.+)$/.exec(l);
    const age = m ? timeMs(m[3]) : null;
    if (m && age != null) procs.push({ pid: Number(m[1]), ppid: Number(m[2]), startedAt: now - age, name: m[6].trim(), cpuMs: timeMs(m[4]) ?? 0, memoryBytes: Number(m[5]) * 1024 });
  }
  return procs;
}

/**
 * How long the system's table is waited for: 15 s. Idle, Windows answers in about half a second; but a Stop often
 * comes on a machine kept busy by the very command being stopped, and beside 64 busy processes PowerShell took
 * 3.6–5.7 s to start and 12–15 s to read the table — a shorter wait there reads nothing, and the Stop ends nothing.
 * A Stop waits for this read before the agent hears its cancel (`startedSince`), so on such a machine the cancel
 * waits as long, the command running on meanwhile: the read must see the command's shell before the cancel ends it.
 * The looks after the cancel (`leftRunning`) hold the turn's end as long each. A system that does not answer even
 * then is given up on: the table is then none, and said so.
 */
export const LIST_WAIT_MS = 15_000;

/**
 * The system's processes now; none where its table cannot be read, said to `log`. On Windows its own table first
 * (proc-tree.js `windowsTable`: no WMI, which a busy machine stalls), Get-CimInstance's where that type cannot run.
 * @param {{ platform?: string, log?: (level: string, text: string) => void, now?: () => number, waitMs?: number, exec?: typeof execFile, table?: typeof windowsTable }} [o]
 *   `waitMs`: how long the table is waited for; `exec`: what runs the program that reads it where Windows' own table
 *   cannot be read; `table`: what reads that
 * @returns {Promise<Proc[]>}
 */
export async function listProcesses({ platform = process.platform, log = () => {}, now = Date.now, waitMs = LIST_WAIT_MS, exec = execFile, table = windowsTable } = {}) {
  const win = platform === "win32";
  const began = now();
  if (win) {
    const t = await table({ waitMs });
    if (t.procs) return t.procs;
    // Read and failed — out of time, or on its way —: the same table through WMI would fare no better in what is left.
    if (t.started) {
      log("warn", `the system's process table could not be read (${t.why})`);
      return [];
    }
  }
  return listBy({ win, log, now, waitMs: Math.max(1000, waitMs - (now() - began)), exec });
}

/**
 * The system's processes through PowerShell's Get-CimInstance on Windows, ps elsewhere; none where they cannot be read.
 * @param {{ win: boolean, log: (level: string, text: string) => void, now: () => number, waitMs: number, exec: typeof execFile }} o
 * @returns {Promise<Proc[]>}
 */
function listBy({ win, log, now, waitMs, exec }) {
  const file = win ? win32.join(process.env.SystemRoot || process.env.SYSTEMROOT || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe") : "ps";
  const args = win ? ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_ROWS] : ["-A", "-o", "pid=,ppid=,etime=,time=,rss=,comm="];
  return new Promise((done) => {
    try {
      exec(file, args, { windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: waitMs }, (/** @type {any} */ e, stdout) => {
        if (e) log("warn", `the system's process table could not be read (${e.killed ? `no answer within ${waitMs / 1000} s` : String(e.message).slice(0, 160)})`);
        done(e ? [] : win ? readWindowsRows(stdout) : readPsRows(stdout, now()));
      });
    } catch (/** @type {any} */ e) {
      log("warn", `the system's process table could not be read (${String(e?.message).slice(0, 160)})`);
      done([]);
    }
  });
}

/**
 * Whether a process is a console host: Windows' (conhost.exe), or the same host as Windows Terminal and node-pty ship
 * it (OpenConsole.exe). Windows makes one under a console program given a console of its own — a shell an agent starts
 * with no window has one — and a program that opens a pseudo console makes one under itself. It hosts that console
 * and ends with it, as the last process on it ends or its maker closes it: under a process of the tree it is that
 * process's console, not a program the command ran, and none of what a stop reads, counts, names or ends. It outlives
 * the shell an agent ends while the command left running is still on that console, and on a loaded machine a moment
 * past its last process, past a stop's second look: named, it read as a program the agent left running. What runs
 * under one (one run as a program) is the command's all the same.
 * @param {Proc} p
 */
const consoleHost = (p) => /^(?:conhost|openconsole)\.exe$/i.test(p.name);

/**
 * A table's processes by id, and what runs under each. A process older than its parent is no child of it — the
 * system gave a dead parent's id to another — and is under nothing. Each is walked to once: a table read while ids
 * changed hands may show two processes begun in the same moment (ps's whole second) each under the other.
 * @param {Proc[]} procs
 */
function tree(procs) {
  const by = new Map(procs.map((p) => [p.pid, p]));
  /** @type {Map<number, Proc[]>} */
  const kids = new Map();
  for (const p of procs) {
    const parent = by.get(p.ppid);
    if (!parent || p.pid === p.ppid || p.startedAt < parent.startedAt) continue;
    let list = kids.get(p.ppid);
    if (!list) kids.set(p.ppid, (list = []));
    list.push(p);
  }
  /**
   * Every process under `pid`, each once and before what runs under it, its console hosts aside (`consoleHost`).
   * @param {number} pid @param {Set<number>} [seen]  the processes walked to already @returns {Proc[]}
   */
  const under = (pid, seen = new Set([pid])) => {
    /** @type {Proc[]} */
    const out = [];
    for (const k of kids.get(pid) || []) {
      if (seen.has(k.pid)) continue;
      seen.add(k.pid);
      if (!consoleHost(k)) out.push(k);
      out.push(...under(k.pid, seen));
    }
    return out;
  };
  return { by, kids, under };
}

/**
 * Everything `root` has started since `since`: each process born under it from then on whose parent was there
 * before, with all that runs under it — the console hosts made for them, or for `root`, aside (`consoleHost`).
 * @param {Proc[]} procs @param {number} root @param {number} since @returns {Proc[]}
 */
export function startedUnder(procs, root, since) {
  const { by, kids, under } = tree(procs);
  const seen = new Set([root]);
  /** What is new under `pid`: a process born since, with all under it, else what is new under an older one. @param {number} pid @returns {Proc[]} */
  const fresh = (pid) => {
    /** @type {Proc[]} */
    const out = [];
    for (const k of kids.get(pid) || []) {
      if (seen.has(k.pid)) continue;
      seen.add(k.pid);
      out.push(...(k.startedAt >= since ? [k, ...under(k.pid, seen)] : fresh(k.pid)));
    }
    return out;
  };
  return by.has(root) ? fresh(root).filter((p) => !consoleHost(p)) : [];
}

/**
 * How far before a clock read just before a spawn Windows may say the process was made: one tick of a coarse system
 * clock (15.6 ms) with room to spare. Measured 11-27: 48 shells made 1–2 ms after it, none before.
 */
const SPAWN_SLACK_MS = 50;

/**
 * What Windows' table still holds of shells Filament started (adapters/tools/shell.js; its watcher, shell-reaper.js): a
 * shell that still runs (made where Filament started it), and each shell's children made between its start and its
 * end, or `endedAt` — a process made under a shell's id after that shell ended is another's —, with everything under
 * those. A shell gone leaves its children nobody's, so only the times tell them. → their ids, each once.
 * @param {{ pid: number, ppid: number, startedAt: number }[]} table
 * @param {{ pid?: number, at: number, ended?: number }[]} shells  `at`: the clock read just before its spawn; `ended`: when it was seen to end
 * @param {number} endedAt  the latest any of them can have made a process
 * @returns {number[]}
 */
export function orphansOf(table, shells, endedAt) {
  /** @type {Map<number, typeof table>} */
  const byParent = new Map();
  for (const r of table) {
    let list = byParent.get(r.ppid);
    if (!list) byParent.set(r.ppid, (list = []));
    list.push(r);
  }
  /** @type {Set<number>} */
  const out = new Set();
  /** @param {(typeof table)[number]} r */
  const under = (r) => {
    if (out.has(r.pid)) return;
    out.add(r.pid);
    // A live parent's id is its own: its children are those made after it.
    for (const c of byParent.get(r.pid) || []) if (c.startedAt >= r.startedAt) under(c);
  };
  for (const e of shells) {
    if (!e.pid) continue;
    const until = Math.min(e.ended ?? endedAt, endedAt);
    const made = (/** @type {(typeof table)[number]} */ r) => r.startedAt >= e.at - SPAWN_SLACK_MS && r.startedAt <= until;
    const shell = table.find((r) => r.pid === e.pid && made(r));
    if (shell) under(shell);
    else for (const c of byParent.get(e.pid) || []) if (made(c)) under(c);
  }
  return [...out];
}

/** One process in two tables: the same id, begun at the same time — to ps's whole second. @param {Proc} a @param {Proc} b */
const same = (a, b) => a.pid === b.pid && Math.abs(a.startedAt - b.startedAt) < 1500;

/**
 * Which of `was` a later table still holds, as the tops of what is left: each one whose parent of then runs no more
 * (the agent ended its shell and left what the shell ran) or was never the command's.
 * @param {Proc[]} procs @param {Proc[]} was @returns {Left[]}
 */
export function stillRunning(procs, was) {
  const { by, under } = tree(procs);
  const alive = was.filter((w) => {
    const now = by.get(w.pid);
    return !!now && same(now, w);
  });
  return alive.filter((w) => !alive.some((a) => a.pid === w.ppid)).map((w) => ({ pid: w.pid, name: w.name, startedAt: w.startedAt, under: under(w.pid).length }));
}

/**
 * What the agent's process has started since a command of its began, read now: at the stop, before the agent hears
 * its cancel. → null where the system's table could not be read.
 * @param {{ agentPid: number, since: number, platform?: string, log?: (level: string, text: string) => void,
 *   list?: typeof listProcesses, waitMs?: number }} o  `since`: when the earliest command still open at the stop began;
 *   `waitMs`: how long the table is waited for
 * @returns {Promise<Proc[] | null>}
 */
export async function startedSince({ agentPid, since, platform = process.platform, log = () => {}, list = listProcesses, waitMs = LIST_WAIT_MS }) {
  const procs = await list({ platform, log, waitMs });
  return procs.length ? startedUnder(procs, agentPid, since) : null;
}

/**
 * End a process with everything under it: on Windows its tree's end (kill-tree.js `endWindowsTrees`, TASKKILL_MS at
 * most), the process the one `procs` saw (made no later than it says); elsewhere each process under it is killed, the
 * deepest first, then itself — under it as `tree` reads the table: each begun no earlier than its parent, each once.
 * → whether it is gone.
 * @param {number} pid @param {{ platform?: string, procs?: Proc[], signal?: (pid: number, signal: NodeJS.Signals) => unknown }} [o]
 *   `procs`: the table the tree is read from; `signal`: the system's kill (`process.kill`), for tests
 * @returns {Promise<boolean>}
 */
export async function endTree(pid, { platform = process.platform, procs = [], signal = (p, s) => process.kill(p, s) } = {}) {
  if (platform !== "win32") {
    const { under } = tree(procs);
    let ended = true;
    for (const id of [...under(pid).map((p) => p.pid).reverse(), pid]) {
      try {
        signal(id, "SIGKILL");
      } catch (/** @type {any} */ e) {
        if (e?.code !== "ESRCH") ended = false;
      }
    }
    return ended;
  }
  const seen = procs.find((p) => p.pid === pid);
  // To the millisecond each table says it, the one read through WMI rounded its own way.
  const kill = await endWindowsTrees([{ pid, ...(seen ? { notAfter: seen.startedAt + 1 } : {}) }], { waitMs: TASKKILL_MS });
  return kill.through && !kill.why;
}

/**
 * Everything under `pid` killed elsewhere than Windows (kill-tree.js `killTree`), where nothing holds an id while the
 * table is read: each proven its tree's before it is signalled. The tree is frozen from the top (SIGSTOP) — `pid` first,
 * whose id its caller holds —, read from the system's table again once each level is frozen, the children of every
 * frozen process taken (as `tree` reads them: each begun no earlier than its parent, each once): a frozen process
 * neither ends nor reaps a child, so an id the table shows under one stays that child's. Then each is killed from the
 * bottom (SIGKILL), so no parent reaps a child before its own kill. `pid` itself is left frozen, for its caller's kill
 * and SIGCONT. A table that cannot be read, or `waitMs` run out, ends the walk where it is. → whether `pid` was frozen
 * (else nothing under it was looked for).
 * @param {number} pid
 * @param {{ waitMs: number, list?: typeof listProcesses, signal?: (pid: number, signal: NodeJS.Signals) => unknown }} o
 *   `list` reads the table and `signal` sends: the system's, for tests
 * @returns {Promise<boolean>}
 */
export async function freezeUnder(pid, { waitMs, list = listProcesses, signal = (p, s) => process.kill(p, s) }) {
  const send = (/** @type {number} */ id, /** @type {NodeJS.Signals} */ s) => {
    try {
      signal(id, s);
      return true;
    } catch {
      return false;
    }
  };
  if (!send(pid, "SIGSTOP")) return false;
  const by = Date.now() + waitMs;
  /** The processes frozen under `pid`, each after its parent. @type {number[]} */
  const frozen = [];
  /** Those taken: frozen, or gone or refused as they were. */
  const taken = new Set([pid]);
  try {
    while (Date.now() < by) {
      const procs = await list({ platform: "posix", waitMs: Math.max(1000, by - Date.now()) });
      const { kids } = tree(procs);
      const fresh = [pid, ...frozen].flatMap((id) => (kids.get(id) || []).filter((k) => !taken.has(k.pid)));
      if (!fresh.length) break;
      for (const k of fresh) {
        taken.add(k.pid);
        if (send(k.pid, "SIGSTOP")) frozen.push(k.pid);
      }
    }
  } finally {
    for (const id of frozen.reverse()) send(id, "SIGKILL");
  }
  return true;
}

/** How long after a first look the second comes: what an agent was ending as it answered its cancel is gone by then. */
const SECOND_LOOK_MS = 700;

/**
 * What the agent left running of a stopped turn's commands, dealt with: of what they had started at the stop (`was`),
 * what still runs once the cancel is answered, and again a moment later (an agent that ends its own commands may
 * still be ending them), is ended where the command ran `alone`, and named either way. On Windows several are ended
 * at once (`endAll`, one walk of the system's table); where that does not go through, the table read again says which
 * ended: one ended whole, nothing of what ran under it at the stop still running.
 * @param {{ was: Proc[] | null, alone: boolean, platform?: string, log?: (level: string, text: string) => void,
 *   list?: typeof listProcesses, end?: typeof endTree, endAll?: typeof endWindowsTrees, pause?: (ms: number) => Promise<void>, waitMs?: number }} o
 *   `was`: null where the table could not be read at the stop; `waitMs`: how long each look waits for the table
 * @returns {Promise<{ ended: Left[], left: Left[], alone: boolean, unread?: boolean } | null>}  null where nothing
 *   was left running; `unread`: the system's table could not be read, so what was left is not known
 */
export async function leftRunning({ was, alone, platform = process.platform, log = () => {}, list = listProcesses, end = endTree, endAll = endWindowsTrees, pause = (ms) => new Promise((r) => setTimeout(r, ms)), waitMs = LIST_WAIT_MS }) {
  const unread = { ended: [], left: [], alone, unread: true };
  if (!was) return unread;
  if (!was.length) return null;
  const first = await list({ platform, log, waitMs });
  if (!first.length) return unread;
  if (!stillRunning(first, was).length) return null;
  await pause(SECOND_LOOK_MS);
  const procs = await list({ platform, log, waitMs });
  if (!procs.length) return unread;
  const still = stillRunning(procs, was);
  if (!still.length) return null;
  if (!alone) return { ended: [], left: still, alone };
  /** @type {Left[]} */
  const ended = [];
  /** @type {Left[]} */
  const left = [];
  if (platform === "win32" && end === endTree && still.length > 1) {
    const byPid = new Map(procs.map((p) => [p.pid, p]));
    const roots = still.map((b) => {
      const seen = byPid.get(b.pid);
      return { pid: b.pid, ...(seen ? { notAfter: seen.startedAt + 1 } : {}) };
    });
    const kill = await endAll(roots, { waitMs: TASKKILL_MS });
    if (kill.through && !kill.why) {
      ended.push(...still);
    } else {
      const after = await list({ platform, log, waitMs });
      const now = tree(after).by;
      const { under } = tree(procs);
      /** @param {Proc} p */
      const runs = (p) => {
        const there = now.get(p.pid);
        return !!there && same(there, p);
      };
      for (const b of still) {
        const own = byPid.get(b.pid);
        (!after.length || (own && runs(own)) || under(b.pid).some(runs) ? left : ended).push(b);
      }
    }
  } else {
    for (const b of still) ((await end(b.pid, { platform, procs })) ? ended : left).push(b);
  }
  return { ended, left, alone };
}

/** A process left running in words: its name, its id, and how many run under it. @param {Left} b */
const named = (b) => `${b.name} (process ${b.pid}${b.under ? `, ${b.under} more under it` : ""})`;

/**
 * What became of the stopped turn's commands, for the developer; "" where nothing was left running.
 * @param {{ ended: Left[], left: Left[], alone: boolean, unread?: boolean } | null} found @param {string} agent  the agent's name
 */
export function leftRunningWords(found, agent) {
  if (!found) return "";
  if (found.unread) return `Filament could not read this system's processes, so it cannot tell whether ${agent} left the stopped command running.`;
  const said = [];
  if (found.ended.length) said.push(`${agent} left the stopped command running, so Filament ended it: ${found.ended.map(named).join(", ")}.`);
  if (found.left.length)
    said.push(
      found.alone
        ? `${agent} left the stopped command running, and Filament could not end it: ${found.left.map(named).join(", ")}.`
        : `Something ${agent} started while the stopped command ran is still running: ${found.left.map(named).join(", ")}. Filament ended none of it: ${agent} was doing other work then, and it cannot tell which of these the stopped command started.`,
    );
  return said.join(" ");
}
