// @ts-check
// What ends Filament's commands where Filament ends without stopping them (adapters/tools/shell-reaper.js,
// t-shell-crash): the orphans' walk of Windows' process table on made-up rows, the words its report makes, and, on this
// machine, a process that starts commands as Filament does and is killed with no stop, while a stop is under way, or
// while a stop begun after its shell ended is — nothing of its commands is left, and what was stopped is reported; and
// a watcher that cannot run is said once, and not started again at every command.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { POWERSHELL, reapedWords, SHELL } from "../src/adapters/tools/shell.js";
import { orphansOf } from "../src/adapters/tools/shell-reaper.js";
import { scratchDir } from "./helpers/scratch.js";
import { until } from "./helpers/wait.js";

const SHELL_URL = new URL("../src/adapters/tools/shell.js", import.meta.url).href;

describe("the orphans of a Filament's commands (shell-reaper.js orphansOf)", () => {
  // (fails before: no — a guard: a process given a shell's id after the shell ended is never taken for it)
  test("a dead shell's children made while it ran, with all under them; never a child of a process given its id since; a shell that still runs, with its tree", () => {
    const table = [
      { pid: 11, ppid: 10, startedAt: 2_000 }, // the dead shell's child
      { pid: 12, ppid: 11, startedAt: 2_500 }, // under it
      { pid: 13, ppid: 11, startedAt: 1_500 }, // under 11's id, but made before 11: another's
      { pid: 14, ppid: 10, startedAt: 6_000 }, // made under 10's id after the shell ended: another's
      { pid: 15, ppid: 10, startedAt: 900 }, // made under 10's id before Filament started the shell: another's
      { pid: 20, ppid: 1, startedAt: 3_001 }, // a shell that still runs
      { pid: 21, ppid: 20, startedAt: 3_100 },
      { pid: 30, ppid: 1, startedAt: 100 }, // a process with a listed shell's id, made long before it
      { pid: 31, ppid: 30, startedAt: 200 },
    ];
    const listed = [
      { key: "a", pid: 10, at: 1_000, ended: 5_000 },
      { key: "b", pid: 20, at: 3_000 },
      { key: "c", pid: 30, at: 9_000 },
    ];
    assert.deepEqual(orphansOf(table, listed, 10_000).sort(), [11, 12, 20, 21]);
    assert.deepEqual(orphansOf(table, [{ key: "a", pid: 10, at: 1_000 }], 4_000).sort(), [11, 12], "unsaid, its end is Filament's");
  });
});

describe("what the watcher stopped, said at the next start (shell.js reapedWords)", () => {
  // (fails before: yes — nothing said what the watcher stopped, nor whether it could)
  test("its commands, the processes they left and what it could not tell, once: the report is gone once read", () => {
    const dir = scratchDir("filament-reaped-");
    const file = join(dir, "shells-reaped.json");
    assert.equal(reapedWords(file), null, "no report, no words");
    writeFileSync(file, JSON.stringify({ at: Date.UTC(2026, 10, 27, 9, 30), commands: 2, processes: 3, left: "" }));
    assert.equal(reapedWords(file), "shells: Filament ended 2026-11-27T09:30:00.000Z without stopping 2 commands; the watcher it leaves for that stopped them, with 3 processes they left running");
    assert.equal(existsSync(file), false);
    writeFileSync(file, JSON.stringify({ at: Date.UTC(2026, 10, 27, 9, 30), commands: 1, processes: 0, left: "the system's process table could not be read (no answer within 30 s)" }));
    assert.equal(reapedWords(file), "shells: Filament ended 2026-11-27T09:30:00.000Z without stopping 1 command; the watcher it leaves for that stopped them; it could not tell whether all of them ended: the system's process table could not be read (no answer within 30 s)");
    writeFileSync(file, "{ not json");
    assert.equal(reapedWords(file), null);
    assert.equal(existsSync(file), false, "a report it cannot read goes too");
  });
});

describe("a watcher that cannot run (shell.js startWatcher)", () => {
  // (fails before: yes — its end was unheard, and every command's lines started another)
  test("its end is said once with what it printed, and the commands of the next minute start none", async () => {
    const dir = scratchDir("filament-watcher-fault-");
    const starts = join(dir, "starts.txt");
    const script = join(dir, "broken-watcher.mjs");
    writeFileSync(script, `import { appendFileSync } from "node:fs";\nappendFileSync(${JSON.stringify(starts)}, "start\\n");\nconsole.error("this watcher cannot run");\nprocess.exit(3);\n`);
    const code = `
const { startCommand, SHELL, watcherReports } = await import(${JSON.stringify(SHELL_URL)});
const heard = [];
watcherReports({ script: ${JSON.stringify(script)}, log: (level, text) => heard.push({ level, text }) });
const run = () => new Promise((r) => startCommand(SHELL, "exit 0", { cwd: ${JSON.stringify(dir)}, env: process.env }).proc.once("close", r));
await run();
const t0 = Date.now();
while (!heard.length && Date.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 50));
await run();
await run();
await new Promise((r) => setTimeout(r, 1000));
console.log(JSON.stringify(heard));`;
    const out = execFileSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8", windowsHide: true, timeout: 60_000 });
    const heard = JSON.parse(out.trim().split("\n").pop() || "[]");
    assert.equal(heard.length, 1, out);
    assert.equal(heard[0].level, "warn");
    assert.match(heard[0].text, /ended by itself \(code 3\): this watcher cannot run; it starts again at a command from 60 s on$/);
    assert.equal(readFileSync(starts, "utf8"), "start\n", "started once, not at each command");
  });
});

/**
 * The processes whose command line carries `marker`, as Windows lists them — read only.
 * @param {string} marker @returns {{ ProcessId: number, Name: string }[]}
 */
const running = (marker) =>
  JSON.parse(
    execFileSync(
      String(POWERSHELL?.file),
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", `ConvertTo-Json -Compress -InputObject @(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${marker}*' -and $_.Name -ne 'powershell.exe' -and $_.Name -ne 'pwsh.exe' } | Select-Object ProcessId, Name)`],
      { encoding: "utf8", windowsHide: true },
    ).trim() || "[]",
  );

/**
 * A process that starts, as Filament does, a Git Bash command that forks a sleep and sleeps, and a PowerShell command
 * that runs node — or, `left`, a Git Bash command that forks a sleep and exits, waited for —; says "started"; and,
 * with `stops`, begins the bash command's stop and exits `stops` ms into it — 0: as soon as what the stop told the
 * watcher is written, before its first look can end anything. Its watcher reports in `report`.
 * @param {string} m  the marker its programs carry @param {number | null} stops @param {string} report
 * @param {{ left?: boolean }} [o]
 */
async function filamentLike(m, stops, report, { left = false } = {}) {
  const cwd = scratchDir("filament-reaper-");
  const code = `
const { startCommand, SHELL, POWERSHELL, watcherReports, flushWatcher } = await import(${JSON.stringify(SHELL_URL)});
watcherReports({ file: ${JSON.stringify(report)} });
${
  left
    ? `const bash = startCommand(SHELL, "(sleep ${m} &) ; exit 0", { cwd: ${JSON.stringify(cwd)}, env: process.env });
await new Promise((r) => bash.proc.once("exit", r));`
    : `const bash = startCommand(SHELL, "(sleep ${m} &) ; sleep ${m}", { cwd: ${JSON.stringify(cwd)}, env: process.env });
startCommand(POWERSHELL, "& '" + process.execPath + "' -e 'setTimeout(() => {}, 120000) /*${m}*/'", { cwd: ${JSON.stringify(cwd)}, env: process.env });`
}
console.log("started");
${stops === null ? "" : `process.stdin.once("data", async () => { void bash.stop(); ${stops ? `setTimeout(() => process.exit(0), ${stops});` : "await flushWatcher(); process.exit(0);"} });`}
setInterval(() => {}, 1000);`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
  await new Promise((done, fail) => {
    createInterface({ input: /** @type {any} */ (child.stdout) }).once("line", done);
    child.once("exit", (c) => fail(new Error(`it ended (${c}) before it started its commands`)));
  });
  await until(() => running(m).length >= (left ? 1 : 3), "its commands' sleeps and node to run", { timeoutMs: 20_000 });
  return child;
}

/** The watcher's report, once it is written. @param {string} file @returns {Promise<{ at: number, commands: number, processes: number, left: string }>} */
async function reportOf(file) {
  await until(() => existsSync(file), "the watcher's report", { timeoutMs: 60_000 });
  return JSON.parse(readFileSync(file, "utf8"));
}

/** @param {import("node:child_process").ChildProcess} child */
const ended = (child) => (child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : new Promise((r) => child.once("exit", r)));

describe("a Filament that ends without stopping its commands (TL-D3, t-shell-crash)", { skip: !(SHELL.kind === "git-bash" && POWERSHELL) && "needs Git Bash and PowerShell" }, () => {
  // (fails before: yes — probed 11-27: Node's job object ended Git Bash's launcher and PowerShell alone; the bash under
  // the launcher, its forked sleep and the node PowerShell started lived on)
  test("killed with no stop: nothing of its commands is left, and its report says what was stopped", async () => {
    const m = String(90 + Math.random()).slice(0, 12);
    const report = join(scratchDir("filament-reaper-report-"), "shells-reaped.json");
    const child = await filamentLike(m, null, report);
    child.kill();
    await ended(child);
    await until(() => running(m).length === 0, "its commands to be ended", { timeoutMs: 60_000 });
    const r = await reportOf(report);
    assert.equal(r.commands, 2);
    // At least the node PowerShell ran, under its dead shell: what carries the tag in MSYS is its rounds' first.
    assert.ok(r.processes >= 1, JSON.stringify(r));
    assert.equal(r.left, "");
  });

  // (fails before: yes — the stop's scan died with it, and what it had not reached ran on)
  test("ended while a stop of a command is under way: nothing of its commands is left", async () => {
    const m = String(90 + Math.random()).slice(0, 12);
    const report = join(scratchDir("filament-reaper-report-"), "shells-reaped.json");
    const child = await filamentLike(m, 300, report);
    child.stdin?.write("stop\n");
    await ended(child);
    await until(() => running(m).length === 0, "its commands to be ended", { timeoutMs: 60_000 });
  });

  // (fails before: yes — the drops its stops wrote last were still on their way as it exited: the watcher looked
  // for those commands again, and reported them stopped)
  test("a clean end, its stops done and what it told the watcher written through: the watcher has nothing to stop, and reports nothing", async () => {
    const dir = scratchDir("filament-reaper-clean-");
    const report = join(dir, "shells-reaped.json");
    const code = `
const { startCommand, SHELL, watcherReports, flushWatcher } = await import(${JSON.stringify(SHELL_URL)});
watcherReports({ file: ${JSON.stringify(report)} });
const cmds = Array.from({ length: 4 }, () => startCommand(SHELL, "sleep 30", { cwd: ${JSON.stringify(dir)}, env: process.env }));
await new Promise((r) => setTimeout(r, 500));
await Promise.all(cmds.map((c) => c.stop()));
await flushWatcher();
console.log(process.pid);
process.exit(0);`;
    const pid = Number(execFileSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8", windowsHide: true, timeout: 60_000 }).trim());
    // Its watcher, a child of a process gone, ends at its stdin's end: with something listed, only after looking for it.
    const watchers = () =>
      Number(
        execFileSync(String(POWERSHELL?.file), ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", `@(Get-CimInstance Win32_Process -Filter "ParentProcessId = ${pid}" | Where-Object { $_.CommandLine -like '*shell-reaper.js*' }).Count`], {
          encoding: "utf8",
          windowsHide: true,
        }).trim(),
      );
    await until(() => watchers() === 0, "its watcher to end", { timeoutMs: 60_000 });
    assert.equal(existsSync(report), false, existsSync(report) ? readFileSync(report, "utf8") : "");
  });

  // (fails before: yes — its shell's end let it go, and the stop begun after it went unwatched: the sleep ran on)
  test("ended while a stop begun after its command's shell ended is under way: what the shell left is ended", async () => {
    const m = String(90 + Math.random()).slice(0, 12);
    const report = join(scratchDir("filament-reaper-report-"), "shells-reaped.json");
    const child = await filamentLike(m, 0, report, { left: true });
    child.stdin?.write("stop\n");
    await ended(child);
    await until(() => running(m).length === 0, "what its command left to be ended", { timeoutMs: 60_000 });
    assert.equal((await reportOf(report)).commands, 1);
  });
});
