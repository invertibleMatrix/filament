// @ts-check
// Where the person's machines come in from anywhere (12-25): a port listened at by a process of its own (door-child.js),
// which lets in the keys it is told and hands each connection on over the pipe between the two. That process is all a
// stranger can reach; one that ends is started again, a little later each time.
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createCarrier } from "./carrier.js";

const CHILD = fileURLToPath(new URL("./door-child.js", import.meta.url));
/** How long after it ended it is started again. */
const AGAIN_MS = Object.freeze([500, 5000, 30_000]);
/** One that stood this long ended for a reason of its own: the next is started soon again. */
const STOOD_MS = 60_000;

/** What the process is given of Filament's environment: what Windows needs alone, none of the keys it may hold. */
const envOf = () => {
  /** @type {Record<string, string>} */
  const env = { ELECTRON_RUN_AS_NODE: "1" };
  for (const k of ["SystemRoot", "SYSTEMROOT"]) if (process.env[k]) env[k] = String(process.env[k]);
  return env;
};

/** A machine let in: its key, where it called from, and its connection. @typedef {{ key: string, address: string, port: number, stream: import("./carrier.js").Stream }} Caller */

/**
 * @param {{ onCaller: (c: Caller) => void, onMoved?: () => void, log?: (level: string, msg: string) => void, host?: string, againMs?: readonly number[] }} o
 *   `onMoved`: it listens now, or no more; `host`: where it listens, every address of this machine's (tests: loopback)
 */
export function createDoor({ onCaller, onMoved = () => {}, log = () => {}, host = "0.0.0.0", againMs = AGAIN_MS }) {
  /** @type {import("node:child_process").ChildProcess | null} */
  let child = null;
  /** What it is to do, while it is on. @type {{ port: number, key: string, cert: string } | null} */
  let want = null;
  /** @type {readonly string[]} */
  let keys = [];
  let listening = 0;
  let error = "";
  let failed = 0;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;

  /** @param {number} port @param {string} [why] */
  const say = (port, why = "") => {
    if (listening === port && error === why) return;
    listening = port;
    error = why;
    onMoved();
  };
  const end = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    const c = child;
    child = null;
    c?.kill();
    return c && c.exitCode === null && c.signalCode === null ? new Promise((r) => c.once("exit", r)) : Promise.resolve();
  };
  const begin = () => {
    if (!want || child) return;
    const it = want;
    const since = Date.now();
    // Overlapped: Windows's ordinary pipe writes nothing while its other way is read.
    const c = fork(CHILD, [], { env: envOf(), execArgv: ["--no-warnings"], stdio: ["ignore", "ignore", "pipe", "ipc", "overlapped"], windowsHide: true });
    child = c;
    let said = "";
    c.stderr?.on("data", (d) => (said = (said + d).slice(-2000)));
    const pipe = createCarrier({
      socket: /** @type {import("node:stream").Duplex} */ (c.stdio[4]),
      dialled: true,
      pingMs: 60_000,
      deadMs: Infinity,
      take: ({ key, address, port }) => (typeof key === "string" && keys.includes(key) ? (stream) => onCaller({ key, address: String(address), port: Number(port), stream }) : "that machine is let in no more"),
    });
    c.on("message", (/** @type {any} */ m) => {
      if (child !== c) return;
      if (m?.ready) c.send({ keys, listen: { ...it, host } });
      else if (m?.listening) say(m.listening);
      else if (m?.failed) say(0, m.failed === "in use" ? `port ${it.port} is in use by another program: choose another` : `it could not listen on port ${it.port}: ${m.failed}`);
    });
    const gone = (/** @type {string} */ why) => {
      pipe.close("the door closed");
      if (child !== c) return;
      child = null;
      failed = Date.now() - since > STOOD_MS ? 0 : failed + 1;
      log("warn", `[link] the process that lets your machines in from anywhere ended${why ? ` (${why})` : ""}: it is started again`);
      say(0, "it is starting again");
      timer = setTimeout(begin, againMs[Math.min(Math.max(failed, 1), againMs.length) - 1]);
      timer.unref?.();
    };
    c.once("exit", (code) => gone(said.trim().split("\n").at(-1) || String(code ?? "a signal")));
    c.once("error", (e) => gone(e.message));
  };

  return {
    /** Where it listens, 0 for nowhere; why not, "" for no reason; its process, 0 for none. */
    state: () => ({ port: listening, error, pid: child?.pid ?? 0 }),
    /** The keys let in: one left out is hung up on. @param {readonly string[]} list */
    admit(list) {
      if (list.length === keys.length && list.every((k) => keys.includes(k))) return;
      keys = [...list];
      child?.connected && child.send({ keys });
    },
    /** Listens at a port with the door's certificate; asked for another, it is started anew. @param {{ port: number, key: string, cert: string }} o */
    async open(o) {
      if (want && child && want.port === o.port && want.key === o.key) return;
      want = o;
      failed = 0;
      await end();
      begin();
    },
    /** Listens nowhere, and every machine that came in is hung up on. */
    async close() {
      want = null;
      await end();
      say(0);
    },
  };
}

/** @typedef {ReturnType<typeof createDoor>} Door */
