#!/usr/bin/env node
// Filament CLI: start Filament, and drive the one that runs — set it up, connect keys and coding agents, send a chat
// its message (src/cli/main.js). Only `start` loads the server: every other command answers at once.
// First, before any module that may start a program: on Windows a bare name is the PATH's, never a project folder's.
import "../src/adapters/tools/own-programs.js";
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { resolveDataDir, portOption } from "../src/services/config/paths.js";

const VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const has = (name) => args.includes(name);
/** The command line past `--data-dir <p>`, which every command takes. */
const commandLine = () => args.filter((a, i) => a !== "--data-dir" && args[i - 1] !== "--data-dir");

// A command other than start ends by itself once its work is done, with its exit code set. `process.exit` there, with
// an agent's process, a call or a timer still closing, can trip libuv's UV_HANDLE_CLOSING assertion on Windows as Node
// tears down (nodejs/node#56645), and the command, its words printed, exits 0xC0000409 in place of its code.
/** The flags of start's and the doctor's that take a value: a value is no command. */
const VALUED = new Set(["--port", "--host", "--pack", "--machine-number", "--agent", "--machine", "--url", "--name", "--code", "--fingerprint"]);
const words = commandLine();
const plain = words.filter((a, i) => !a.startsWith("-") && !VALUED.has(words[i - 1]));
const first = plain[0];
/** bin's own commands: `filament help` names them in the whole help, as --help does. */
const OWN = ["start", "print-key", "where", "doctor"];
if (((has("-h") || has("--help")) && (!first || first === "start")) || (first === "help" && (!plain[1] || OWN.includes(plain[1])))) {
  const { commandsHelp } = await import("../src/cli/main.js");
  console.log(`Filament ${VERSION}

Usage: filament [command] [options]

Run Filament:
  start (default)   Run Filament (model endpoints, the harness and the console)
  print-key         Print the inbound API key agents must use (masked; --reveal at a terminal prints it whole)
  where             Print the data directory and config file path
  doctor            Check the config, the running server and every coding agent; add --turn for one real
                    one-word turn per agent (costs a little), --agent <id> for one agent only

Drive the Filament that runs (filament help <command> says more; --json gives the answer as JSON):
${commandsHelp()}

Options:
  --port <n>        Listen port (overrides config; 0 picks a free port)
  --host <h>        Listen host (overrides config)
  --pack <folder>   Start with a pack, a team of agents as a folder (filament help pack; env FILAMENT_PACK; none: without
                    the one filament pack use keeps)
  --machine-number <n>
                    The data folder is on a drive that moves between machines: this machine's number, higher than that of
                    each before it (next: Filament takes the next one; env FILAMENT_MACHINE_NUMBER). One machine at a
                    time has the folder, every write is on the drive at once, and copies are kept in safe-copies
  --machine <name>  Drive a connected machine's Filament (filament connect connects one; --url <address> names it by
                    its address; env FILAMENT_MACHINE)
  --data-dir <p>    Data directory (default: a Filament folder under your user profile, Filament-dev when run from a
                    git checkout; env FILAMENT_DATA_DIR)
  --open            Open Filament in the browser after start: the harness once a model can answer, the console before
  -v, --version     Print version

Exit codes: 0 done, 1 failed, 2 typed wrong, 3 no Filament answers, 4 needs you (a terminal, a browser),
5 busy (a turn runs), 6 another Filament of the data folder starts or runs (filament start), 7 another machine has the
data folder (filament start --machine-number), 130 stopped.
`);
// Update names a release and repositories names a saved set revision with --version.
} else if ((has("-v") || (has("--version") && first !== "repositories")) && first !== "update") console.log(VERSION);
else {
  const dataDir = resolveDataDir(opt("--data-dir"));
  const cmd = first || "start";
  if (cmd === "print-key") {
    // The key whole only to a person at a terminal who asks: an agent's run of it, or a log, gets it masked.
    const { loadConfig } = await import("../src/config.js");
    const { config } = loadConfig(dataDir);
    const k = config.server.inboundKeys[0] || "";
    console.log(!k ? "(no key configured)" : has("--reveal") && process.stdout.isTTY ? k : `${k.length > 12 ? `${k.slice(0, 4)}…${k.slice(-4)}` : "…"} (--reveal at a terminal prints it whole)`);
  }
  else if (cmd === "where") { const { loadConfig } = await import("../src/config.js"); const { file } = loadConfig(dataDir); console.log(`data dir:    ${dataDir}\nconfig file: ${file}`); }
  else if (cmd === "doctor") { const { runDoctor, formatDoctor } = await import("../src/doctor.js"); const report = await runDoctor({ dataDir, turn: has("--turn"), agentFilter: opt("--agent") || null }); console.log(formatDoctor(report)); process.exitCode = report.summary.fail ? 1 : 0; }
  else if (cmd === "start") await start(dataDir);
  else {
    const { runCli } = await import("../src/cli/main.js");
    const code = await runCli(commandLine(), { dataDir });
    if (code == null) { console.error(`filament: no command "${cmd === "help" ? plain[1] : cmd}" — filament --help lists them`); process.exitCode = 2; }
    else process.exitCode = code;
  }
}

/** Run Filament from `dataDir` until a signal stops it. @param {string} dataDir */
async function start(dataDir) {
  // The CLI installs memory's engine by itself when memory is on and it is missing (HarnessV3-AtHome AH-D2).
  let port;
  try { port = has("--port") ? portOption(opt("--port")) : undefined; } catch (/** @type {any} */ e) { console.error(`Filament: ${e.message}`); process.exit(2); }
  if (has("--pack") && !opt("--pack")) { console.error("Filament: --pack names a pack's folder, or none"); process.exit(2); }
  // The pack of this start, taken out of the environment, so a Filament one of its programs starts has its own.
  const pack = has("--pack") ? opt("--pack") : process.env.FILAMENT_PACK;
  delete process.env.FILAMENT_PACK;
  const numbered = has("--machine-number") ? (opt("--machine-number") ?? "") : process.env.FILAMENT_MACHINE_NUMBER || undefined;
  delete process.env.FILAMENT_MACHINE_NUMBER;
  // Where systemd's unit runs this data folder's Filament (filament service install), it is started through systemctl —
  // not run here beside it, where systemd would not restart it after a crash, nor stop it; on a Windows host or a Mac,
  // through its task's or LaunchAgent's runner. Not where systemd, the runner or the app runs this very start:
  // FILAMENT_SUPERVISOR says so. The JetBrains plugin's start (`plugin`) is no runner: a service there still runs it.
  const runner = process.env.FILAMENT_SUPERVISOR && process.env.FILAMENT_SUPERVISOR !== "plugin";
  if ((process.platform === "linux" || process.platform === "win32" || process.platform === "darwin") && !runner) {
    const { startUnit } = await import("../src/cli/service.js");
    const flags = { ...(has("--port") ? { port: String(opt("--port")) } : {}), ...(has("--host") ? { host: String(opt("--host")) } : {}), ...(pack ? { pack } : {}), ...(numbered ? { "machine-number": numbered } : {}) };
    try {
      if (await startUnit({ dataDir, flags, out: (s) => console.log(s) })) return;
    } catch (/** @type {any} */ e) {
      console.error(`filament start: ${e?.message || e}`);
      process.exitCode = typeof e?.code === "number" ? e.code : 1;
      return;
    }
  }
  // What starts Filament again once it stops: the tray says so as it starts it. Taken out of the environment here, so a
  // program Filament runs (an agent's shell, a test of its own) never inherits it.
  const supervisor = process.env.FILAMENT_SUPERVISOR || null;
  delete process.env.FILAMENT_SUPERVISOR;
  // One Filament per data folder, from before it opens anything there: a second start while the first still opens memory,
  // before it listens, raced it on the folder's files (the hunt on x46). Its end lets the lock go; one killed leaves a lock
  // whose process is gone, which the next start takes over.
  const { holderRuns, ownMade, STARTED_ALREADY, takeStartLock } = await import("../src/cli/listening.js");
  /** @param {{ machine?: string }} [o] */
  const lockHere = async (o) => {
    const lock = await takeStartLock(dataDir, o);
    if (!lock.ok) {
      console.error(`Filament: another Filament of this data folder ${lock.pid ? `(pid ${lock.pid}) ` : ""}is starting or runs, so this one does not start: \`filament status\` says how it stands. Where no Filament runs, delete ${lock.file} and start again.`);
      process.exit(STARTED_ALREADY);
    }
    // Another machine has the folder by then, say: its start takes no lock of this one's for its own.
    process.on("exit", () => { try { lock.release(); } catch {} });
  };
  /** @type {ReturnType<typeof createApp> | undefined} */
  let app;
  /** @type {import("../src/services/lease.js").Lease | null} */
  let lease = null;
  if (numbered === undefined) await lockHere();
  else {
    const { ANOTHER_MACHINE, holderWords, machineNumberOf, takeLease, thisMachine } = await import("../src/services/lease.js");
    const { fenceWrites } = await import("../src/files/write-fence.js");
    let number;
    try { number = machineNumberOf(numbered); } catch (/** @type {any} */ e) { console.error(`Filament: ${e.message}`); process.exit(2); }
    const taken = await takeLease(dataDir, number, { version: VERSION, lock: () => lockHere({ machine: thisMachine() }), made: ownMade(), runs: holderRuns, log: (l) => console.log(`Filament: ${l}`) }).catch((e) => ({ ok: /** @type {const} */ (false), why: `the data folder takes no claim of this machine's (${e?.message || e})` }));
    if (!taken.ok) { console.error(`Filament: ${taken.why}`); process.exit(ANOTHER_MACHINE); }
    lease = taken.lease;
    // Until the process has ended: what a stop still writes last asks too.
    fenceWrites(lease.guard);
    lease.onLost((by) => {
      console.error(`Filament: ${holderWords(by, taken.lease.number)} has this data folder now, so this one ends`);
      void Promise.resolve(app?.abandon()).finally(() => process.exit(ANOTHER_MACHINE));
    });
    process.on("exit", lease.release);
  }
  // A unit an install from before this build wrote gives systemd's stop less than this Filament's may take: brought up
  // as it starts, said in its log, never in its way.
  if (supervisor === "systemd")
    void import("../src/cli/service.js").then((s) => s.raiseStopLimit(dataDir)).then((lines) => lines.forEach((l) => console.log(l)), (e) => console.error(`Filament: its unit's stop limit was not looked at (${e?.message || e})`));
  // What an Electron program sets for itself — the desktop app, or a VS Code or Cursor terminal Filament was started from —
  // goes the same way: a program Filament runs would start as plain Node by it (HarnessV3-Native NA-D5).
  const [{ dropElectronVars }, { frontDoorUrl }, { createApp }] = await Promise.all([
    import("../src/adapters/agents/agent-process.js"),
    import("../src/app/readiness.js"),
    import("../src/server.js"),
  ]);
  // Its own code loaded, in ms since the process began: a start's first cost, its files read (the `started in` line).
  const codeAt = performance.now();
  dropElectronVars(process.env);
  // A config that does not read fails here, before anything listens: said in one line, as a start that fails is, so the
  // desktop app's "could not start" shows the cause and not a stack (HarnessV3-Native NA2).
  try {
    app = createApp({ dataDir, overrides: { port, host: opt("--host"), pack, lease }, autoInstall: true, supervisor, telemetry: true });
  } catch (/** @type {any} */ e) {
    console.error(`Filament failed to start: ${e?.message || e}`);
    process.exit(1);
  }
  // Run by the tray or the desktop app, what it prints is kept in a log nobody reads it from: the key is not written whole
  // there (`print-key` gives it).
  const keyWords = (/** @type {string | undefined} */ k) => (!k ? "(none)" : !supervisor ? k : `${k.length > 12 ? `${k.slice(0, 4)}…${k.slice(-4)}` : "…"} (print-key shows it whole)`);
  app.start().then(({ host, port, created, configFile, answering, engine, lan, took }) => {
    // The desktop app that runs it (Electron's utility process, desktop/main.js) hears its start at once, rather than at
    // its next look.
    /** @type {any} */ (process).parentPort?.postMessage({ started: { port } });
    // A wildcard host is reached as localhost; an IPv6 address goes in brackets, as a URL writes it.
    const url = `http://${host === "0.0.0.0" || host === "::" ? "localhost" : host.includes(":") && !host.startsWith("[") ? `[${host}]` : host}:${port}`;
    console.log(`Filament ${VERSION} listening on ${url}`);
    console.log(`  harness     : ${url}/ui/harness.html`);
    console.log(`  console     : ${url}/`);
    console.log(`  anthropic   : ${url}/v1/messages`);
    console.log(`  openai      : ${url}/v1/chat/completions`);
    console.log(`  inbound key : ${keyWords(app.config.server.inboundKeys[0])}`);
    console.log(`  config      : ${configFile}${created ? " (created with defaults)" : ""}`);
    if (lease) console.log(`  machine     : number ${lease.number} of this data folder`);
    // Where the start's time went, in no words of the person's: the next slow start says which part was slow.
    const s = (/** @type {number} */ ms) => `${(ms / 1000).toFixed(1)} s`;
    console.log(`  started in  : ${s(took.ready)} — its code loaded at ${s(codeAt)}, listening at ${s(took.listening)}, memory open at ${s(took.memory)}`);
    // Reach this machine on my network (Settings › Remote access): its addresses and the certificate a browser shows.
    if (lan?.listening) console.log(`  network     : ${lan.addresses.join(", ") || `port ${lan.listening.port}, on no network yet`} (certificate ${lan.fingerprint})`);
    else if (lan?.error) console.log(`  network     : not listening: ${lan.error}`);
    if (engine?.state === "installing") console.log("  memory      : installing its engine in the background; the console shows how far it is");
    if (!answering) console.log("  no model can answer yet: run `filament setup`, or open the console and connect one (Home → Get started).");
    const door = frontDoorUrl(url, answering);
    if (has("--open")) { const c = process.platform === "win32" ? ["cmd", ["/c", "start", "", door]] : process.platform === "darwin" ? ["open", [door]] : ["xdg-open", [door]]; try { spawn(c[0], c[1], { detached: true, stdio: "ignore" }).unref(); } catch {} }
  }).catch((e) => { console.error(`Filament failed to start: ${e.message}`); process.exit(1); });

  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { app.stop().finally(() => process.exit(0)); });
  // A bug in one request must not take every agent session and the dashboard down with it. Log and keep serving.
  process.on("uncaughtException", (e) => { console.error(`[Filament] ${new Date().toISOString()} ERROR uncaught: ${e?.stack || e}`); });
  process.on("unhandledRejection", (e) => { console.error(`[Filament] ${new Date().toISOString()} ERROR unhandled rejection: ${e?.stack || e}`); });
}
