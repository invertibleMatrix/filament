// @ts-check
// Windows' process table, and a process ended with everything under it, without WMI (t-wmi-stop). taskkill /T and
// Get-CimInstance find a process's children through WMI — taskkill.exe asks "SELECT … FROM Win32_Process" for each
// one's ParentProcessId —, which a busy machine slows past their time: under eight test files at a time taskkill
// overran its 10 s some 38 times a run, and where WMI was saturated (HRESULT 0x80041032) every stop failed at once.
// The system's own table holds the same — each process's id, its parent's, when it was made — in one call
// (NtQuerySystemInformation), read through a type Windows PowerShell compiles for the call (as agents/agy-quota.js
// reads the keyring): measured 11-28, 0.3 s idle and 0.6 s with WMI held by 16 loops, where a 7-process tree's
// taskkill /T took 2.3 s and 6.6 s, and Get-CimInstance's table 2.7 s and 6.2 s.
import { execFile } from "node:child_process";
import { win32 } from "node:path";
import { durationWords } from "../../core/text.js";

/**
 * The type: `Rows` prints the table, a process a line (`id`, its parent's, when it was made in ms since 1970, its
 * name, and with `commandLines` its command line, tab-separated); `End` ends trees (`endTrees`).
 */
const TYPE = String.raw`
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class FilamentProcTree {
  [StructLayout(LayoutKind.Sequential)]
  struct Spi {
    public uint NextEntryOffset; public uint NumberOfThreads; public long WorkingSetPrivateSize; public uint HardFaultCount;
    public uint NumberOfThreadsHighWatermark; public ulong CycleTime; public long CreateTime; public long UserTime; public long KernelTime;
    public ushort NameLength; public ushort NameMaxLength; public IntPtr NameBuffer; public int BasePriority;
    public IntPtr UniqueProcessId; public IntPtr InheritedFromUniqueProcessId;
  }
  sealed class Row { public long Pid; public long Ppid; public long Made; public string Name; }
  sealed class Member { public long Made; public long Until = long.MaxValue; public bool Settled; public string Name; }

  [DllImport("ntdll.dll")] static extern int NtQuerySystemInformation(int cls, IntPtr buf, int len, out int needed);
  [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr h, int cls, IntPtr buf, int len, out int needed);
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool TerminateProcess(IntPtr h, uint code);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetProcessTimes(IntPtr h, out long made, out long exited, out long kernel, out long user);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32.dll")] static extern uint WaitForMultipleObjects(uint n, IntPtr[] handles, bool all, uint ms);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);

  const uint TERMINATE = 0x0001, QUERY = 0x1000, SYNCHRONIZE = 0x00100000;
  const int ACCESS_DENIED = 5;
  const char TAB = (char)9, LF = (char)10;

  static List<Row> Snapshot() {
    int len = 1 << 20;
    for (int tries = 0; tries < 8; tries++) {
      IntPtr buf = Marshal.AllocHGlobal(len);
      try {
        int needed;
        int st = NtQuerySystemInformation(5, buf, len, out needed);
        if (st == unchecked((int)0xC0000004)) { len = Math.Max(len * 2, needed + (1 << 16)); continue; }
        if (st != 0) throw new Exception("NtQuerySystemInformation: " + st.ToString("X8"));
        var rows = new List<Row>();
        long off = 0;
        while (true) {
          var p = (Spi)Marshal.PtrToStructure(new IntPtr(buf.ToInt64() + off), typeof(Spi));
          long pid = p.UniqueProcessId.ToInt64();
          if (pid != 0 && p.CreateTime > 0)
            rows.Add(new Row { Pid = pid, Ppid = p.InheritedFromUniqueProcessId.ToInt64(), Made = p.CreateTime, Name = p.NameBuffer == IntPtr.Zero ? "" : Marshal.PtrToStringUni(p.NameBuffer, p.NameLength / 2) });
          if (p.NextEntryOffset == 0) return rows;
          off += p.NextEntryOffset;
        }
      } finally { Marshal.FreeHGlobal(buf); }
    }
    throw new Exception("the process table kept growing");
  }

  static long EpochMs(long fileTime) { return fileTime / 10000 - 11644473600000L; }
  static string Flat(string s) { return (s ?? "").Replace((char)13, ' ').Replace(LF, ' ').Replace(TAB, ' '); }

  static string CommandLine(long pid) {
    IntPtr h = OpenProcess(QUERY, false, (uint)pid);
    if (h == IntPtr.Zero) return "";
    int size = (1 << 16) + 64;
    IntPtr buf = Marshal.AllocHGlobal(size);
    try {
      int needed;
      if (NtQueryInformationProcess(h, 60, buf, size, out needed) != 0) return "";
      int bytes = (ushort)Marshal.ReadInt16(buf);
      IntPtr text = Marshal.ReadIntPtr(buf, IntPtr.Size);
      return text == IntPtr.Zero ? "" : Flat(Marshal.PtrToStringUni(text, bytes / 2));
    } finally { Marshal.FreeHGlobal(buf); CloseHandle(h); }
  }

  public static string Rows(bool commandLines) {
    var sb = new StringBuilder();
    foreach (var r in Snapshot()) {
      sb.Append(r.Pid).Append(TAB).Append(r.Ppid).Append(TAB).Append(EpochMs(r.Made)).Append(TAB).Append(Flat(r.Name));
      if (commandLines) sb.Append(TAB).Append(CommandLine(r.Pid));
      sb.Append(LF);
    }
    return sb.ToString();
  }

  // Whether every one of the handles has ended, within ms.
  static bool AllEnded(List<IntPtr> handles, uint ms) {
    for (int i = 0; i < handles.Count; i += 64) {
      var chunk = handles.GetRange(i, Math.Min(64, handles.Count - i)).ToArray();
      if (WaitForMultipleObjects((uint)chunk.Length, chunk, true, ms) >= 64) return false;
    }
    return true;
  }

  // Each root, as the table holds it (one made after notAfter is another process under its id), with every process
  // made under it or under one of its tree after that one was made and before it was gone, ended — in rounds until a
  // round's table finds nothing new and every one ended is seen to end, or the deadline (ms since 1970). The first
  // round ends what it finds however late the type started, and the second looks whether that was all: a late start
  // is not a failure; the rounds after go on while there is time, the one that finds it gone the last. Each is
  // opened, checked to be the one the table saw (when it was made), and terminated; its handle is held to the end, so
  // no id of the tree's is given to another process meanwhile. Lines: "gone <id>" for a root not running, "left <id>
  // <name>" for one that could not be ended (refused it, or not seen to end), "ended <n>", then "done" or "time".
  public static string End(long[] roots, long[] notAfter, long deadline) {
    var tree = new Dictionary<long, Member>();
    var held = new List<IntPtr>();
    var heldPid = new List<long>();
    var refused = new List<long>();
    var sb = new StringBuilder();
    string end = "time";
    try {
      for (int round = 0; ; round++) {
        var rows = Snapshot();
        var byPid = new Dictionary<long, Row>();
        foreach (var r in rows) byPid[r.Pid] = r;
        int found = 0;
        if (round == 0)
          for (int i = 0; i < roots.Length; i++) {
            Row r;
            if (byPid.TryGetValue(roots[i], out r) && (notAfter[i] <= 0 || EpochMs(r.Made) <= notAfter[i])) {
              if (!tree.ContainsKey(r.Pid)) { tree[r.Pid] = new Member { Made = r.Made, Name = r.Name }; found++; }
            } else sb.Append("gone").Append(TAB).Append(roots[i]).Append(LF);
          }
        // One whose id the table gives another now ended before that one was made.
        foreach (var kv in tree) { Row r; if (byPid.TryGetValue(kv.Key, out r) && r.Made != kv.Value.Made && r.Made < kv.Value.Until) kv.Value.Until = r.Made; }
        for (bool grew = true; grew; ) {
          grew = false;
          foreach (var r in rows) {
            Member parent;
            if (tree.ContainsKey(r.Pid) || !tree.TryGetValue(r.Ppid, out parent) || r.Made < parent.Made || r.Made > parent.Until) continue;
            tree[r.Pid] = new Member { Made = r.Made, Name = r.Name };
            grew = true;
            found++;
          }
        }
        if (round > 0 && found == 0 && AllEnded(held, 0)) { end = "done"; break; }
        bool last = round > 0 && EpochMs(DateTime.UtcNow.ToFileTimeUtc()) >= deadline;
        foreach (var kv in tree) {
          var m = kv.Value;
          if (m.Settled) continue;
          IntPtr h = OpenProcess(TERMINATE | QUERY | SYNCHRONIZE, false, (uint)kv.Key);
          long now = DateTime.UtcNow.ToFileTimeUtc();
          if (h == IntPtr.Zero) {
            m.Settled = true;
            // Not this user's to end (another's, or elevated), where the table still holds it; else gone, and it made
            // nothing after now.
            Row r;
            if (Marshal.GetLastWin32Error() == ACCESS_DENIED && byPid.TryGetValue(kv.Key, out r) && r.Made == m.Made) refused.Add(kv.Key);
            else if (now < m.Until) m.Until = now;
            continue;
          }
          long made, x, k, u;
          if (!GetProcessTimes(h, out made, out x, out k, out u) || made != m.Made) {
            CloseHandle(h);
            m.Settled = true;
            if (now < m.Until) m.Until = now;
            continue;
          }
          TerminateProcess(h, 1);
          m.Settled = true;
          held.Add(h);
          heldPid.Add(kv.Key);
        }
        AllEnded(held, 100);
        if (last) break;
      }
      for (int i = 0; i < held.Count; i++)
        if (WaitForSingleObject(held[i], 0) != 0) sb.Append("left").Append(TAB).Append(heldPid[i]).Append(TAB).Append(Flat(tree[heldPid[i]].Name)).Append(LF);
      foreach (var pid in refused) sb.Append("left").Append(TAB).Append(pid).Append(TAB).Append(Flat(tree[pid].Name)).Append(" (access denied)").Append(LF);
      sb.Append("ended").Append(TAB).Append(held.Count).Append(LF);
    } finally {
      foreach (var h in held) CloseHandle(h);
    }
    return sb.Append(end).Append(LF).ToString();
  }
}
`;

/** Windows PowerShell by its full path: a bare name is looked for in the working folder first. */
const POWERSHELL = () => win32.join(process.env.SystemRoot || process.env.SYSTEMROOT || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
/** The PowerShell the type runs in: Windows' own, but where a test gives another (`usePowerShell`). @type {string | null} */
let powershellGiven = null;

/**
 * How long the type is not tried again once it could not run at all: a machine where it cannot (Constrained Language
 * Mode, csc kept from running) fails the same way each time, and each try costs a PowerShell start before the way
 * around it (taskkill /T, Get-CimInstance) begins.
 */
export const DOWN_MS = 10 * 60_000;
/** Why the type could not run last, and until when it is not tried again; "" while it runs. */
let down = { why: "", until: 0 };
/** Who hears that the type could not run, and that it runs again. @type {(level: string, text: string) => void} */
let report = () => {};
/** Where the type's faults are said (server.js: Filament's log). @param {{ log: (level: string, text: string) => void }} o */
export const procTreeReports = ({ log }) => {
  report = log;
};
/** The type runs in the PowerShell at `file` from now on, tried at once; null for Windows' own. @param {string | null} file */
export const usePowerShell = (file) => {
  powershellGiven = file;
  down = { why: "", until: 0 };
};

/**
 * What a run of the type came to: its output, or why there is none — `started` false where it never got to its
 * call (PowerShell could not start, or could not compile the type: its Constrained Language Mode, csc missing), true
 * where it ran out of time or failed on its way.
 * @typedef {{ ok: true, out: string } | { ok: false, started: boolean, why: string }} Run
 */

/** What the type prints before its call: a run that printed it got as far as its call. */
const LOADED = "loaded\n";

/**
 * A run's end read: its error (`e`, Node's: `killed` where its time ran out, `code` its exit code, or why it could not
 * start), what it printed and what it said in error — its exit code where it said nothing: Node's own words carry the
 * whole encoded script. @param {(Error & { killed?: boolean, code?: number | string | null }) | null} e @param {string} stdout
 * @param {string} stderr @param {number} waitMs @returns {Run}
 */
export function runOutcome(e, stdout, stderr, waitMs) {
  const out = String(stdout || "");
  const started = out.startsWith(LOADED);
  if (!e) return started ? { ok: true, out: out.slice(LOADED.length) } : { ok: false, started: false, why: "the process table's type did not load" };
  const said = String(stderr || "").trim();
  const why = e.killed ? `did not finish in ${durationWords(waitMs)}` : said ? firstError(said) : typeof e.code === "number" ? `Windows PowerShell exited ${e.code}` : firstError(e.message);
  return { ok: false, started: started || !!e.killed, why };
}

/**
 * `call` run on the type in Windows PowerShell, given `waitMs`. The type says it is loaded before the call, so a run
 * that never got there is told from one that did. One that never got there keeps the type from being tried for
 * DOWN_MS, said once; its next run that does is said too. Its output is UTF-8, so a name or command line outside the
 * console's code page comes through.
 * @param {string} call @param {number} waitMs @returns {Promise<Run>}
 */
async function run(call, waitMs) {
  if (Date.now() < down.until) return { ok: false, started: false, why: down.why };
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch {}",
    "Add-Type -TypeDefinition @'",
    TYPE,
    "'@",
    "[Console]::Out.Write('loaded' + [char]10)",
    `[Console]::Out.Write(${call})`,
  ].join("\n");
  /** @type {Run} */
  const r = await new Promise((done) => {
    try {
      execFile(powershellGiven || POWERSHELL(), ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], { windowsHide: true, timeout: waitMs, maxBuffer: 32 * 1024 * 1024 }, (e, stdout, stderr) =>
        done(runOutcome(e, String(stdout), String(stderr), waitMs)),
      );
    } catch (e) {
      done({ ok: false, started: false, why: `could not start Windows PowerShell (${e instanceof Error ? e.message : e})` });
    }
  });
  if (!r.ok && !r.started) {
    if (!down.why) report("warn", `Windows' process table could not be read without WMI (${r.why}): Filament ends processes through taskkill /T and lists them through Get-CimInstance, which a busy machine stalls; it tries again in ${durationWords(DOWN_MS)}`);
    down = { why: r.why, until: Date.now() + DOWN_MS };
  } else if (r.ok && down.why) {
    report("info", "Windows' process table can be read without WMI again");
    down = { why: "", until: 0 };
  }
  return r;
}

/** PowerShell's error in a line: `-EncodedCommand` writes it as CLIXML, the message in its `<S S="Error">` parts. @param {string} text */
function firstError(text) {
  const parts = [...text.matchAll(/<S S="Error">([^<]*)<\/S>/g)].map((m) => m[1].replace(/_x000D__x000A_/g, " ")).join("");
  return (parts || text).replace(/\s+/g, " ").trim().slice(0, 200) || "failed";
}

/**
 * A process of Windows' table: its id, its parent's (the id of the process that made it, which may be another's by
 * now: one made before its parent was is no child of it), when it was made, to the millisecond, by the machine's
 * clock, and its name; its command line where it was asked for (the tests' looks).
 * @typedef {{ pid: number, ppid: number, startedAt: number, name: string, commandLine?: string }} Proc
 */

/** The type's rows as processes. @param {string} text @param {boolean} commandLines @returns {Proc[]} */
export function readRows(text, commandLines = false) {
  /** @type {Proc[]} */
  const procs = [];
  for (const line of String(text).split("\n")) {
    const f = line.split("\t");
    if (f.length < 4 || !/^\d+$/.test(f[0]) || !/^\d+$/.test(f[1]) || !/^-?\d+$/.test(f[2])) continue;
    procs.push({ pid: Number(f[0]), ppid: Number(f[1]), startedAt: Number(f[2]), name: f[3], ...(commandLines ? { commandLine: f.slice(4).join("\t") } : {}) });
  }
  return procs;
}

/**
 * Windows' table now, read without WMI. → its processes, or why it could not be read (`started` as `Run` says it).
 * @param {{ waitMs: number, commandLines?: boolean }} o
 * @returns {Promise<{ procs: Proc[] } | { procs: null, started: boolean, why: string }>}
 */
export async function windowsTable({ waitMs, commandLines = false }) {
  const r = await run(`[FilamentProcTree]::Rows(${commandLines ? "$true" : "$false"})`, waitMs);
  if (!r.ok) return { procs: null, started: r.started, why: r.why };
  const procs = readRows(r.out, commandLines);
  return procs.length ? { procs } : { procs: null, started: true, why: "the process table came back empty" };
}

/**
 * A root of a tree to end: its id, and — where its id was only named, not held — the latest it can have been made
 * (`notAfter`, ms since 1970): the one under that id made later is another process.
 * @typedef {{ pid: number, notAfter?: number }} Root
 */

/**
 * What an end of trees came to: whether it ran through (`through`: each tree's table found nothing new and every
 * process ended was seen to end), why not in words ("" where it did), how many it ended, and `ran`: false where the
 * type never got to its call, so nothing was ended — the caller's to end another way.
 * @typedef {{ ran: boolean, through: boolean, why: string, ended: number }} TreesEnd
 */

/** The type's report of an end, read. @param {string} out @param {number} waitMs @returns {TreesEnd} */
export function readEnd(out, waitMs) {
  const lines = String(out).split("\n").filter(Boolean);
  const ended = Number(lines.find((l) => l.startsWith("ended\t"))?.split("\t")[1] || 0);
  const left = lines.filter((l) => l.startsWith("left\t")).map((l) => {
    const [, pid, ...name] = l.split("\t");
    return `${name.join(" ") || "a process"} (${pid})`;
  });
  const done = lines[lines.length - 1] === "done";
  const why = [!done ? `its tree's end did not settle in ${durationWords(waitMs)}` : "", left.length ? `still running: ${left.join(", ")}` : ""].filter(Boolean).join("; ");
  return { ran: true, through: done && !left.length, why, ended };
}

/**
 * Each root ended with everything under it, without WMI, by `waitMs` (the type's own rounds stop a little before, so
 * its report comes back within it). Only processes the table shows made under a root, or under one of its tree,
 * after that one was made and before it was gone are ended; each is checked to be the one the table saw.
 * @param {Root[]} roots @param {{ waitMs: number }} o @returns {Promise<TreesEnd>}
 */
export function endTrees(roots, { waitMs }) {
  return endTreesBy(roots, Date.now() + Math.max(200, waitMs - Math.min(1500, waitMs / 4)), waitMs);
}

/**
 * `endTrees` with its rounds' deadline given (ms since 1970): past it the first round still ends what it finds, and
 * the second looks whether that was all. @param {Root[]} roots @param {number} deadline @param {number} waitMs
 * @returns {Promise<TreesEnd>}
 */
export async function endTreesBy(roots, deadline, waitMs) {
  if (!roots.length) return { ran: true, through: true, why: "", ended: 0 };
  const list = (/** @type {number[]} */ xs) => `@(${xs.map((x) => `[long]${Math.trunc(x)}`).join(",")})`;
  const r = await run(`[FilamentProcTree]::End([long[]]${list(roots.map((x) => x.pid))}, [long[]]${list(roots.map((x) => x.notAfter ?? 0))}, [long]${Math.trunc(deadline)})`, waitMs);
  if (!r.ok) return { ran: r.started, through: false, why: r.started ? `its tree's end ${r.why}` : r.why, ended: 0 };
  return readEnd(r.out, waitMs);
}
