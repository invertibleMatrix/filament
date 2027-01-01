// @ts-check
// Where the person's machines come in from anywhere (12-25): a port listened at by a process of its own (door-child.js),
// which lets in the keys and the phones it is told and hands each connection on over the pipe between the two. That process is all a
// stranger can reach; one that ends is started again, a little later each time.
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createCarrier } from "./carrier.js";

const CHILD = fileURLToPath(new URL("./door-child.js", import.meta.url));
/** How long after it ended it is started again; the last, too, where the port was another program's. */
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
/** A phone let in: its device here, where it called from, whether this is for an artifact (`art`) of the port its own loopback has for this machine (`near`), and its connection. @typedef {{ phone: string, address: string, port: number, art: boolean, near: number, stream: import("./carrier.js").Stream }} PhoneIn */

/**
 * @param {{ onCaller: (c: Caller) => void, onPhone?: (c: PhoneIn) => void, onMoved?: () => void, log?: (level: string, msg: string) => void, host?: string, againMs?: readonly number[] }} o
 *   `onMoved`: it listens now, or no more; `host`: where it listens, every address of this machine's (tests: loopback)
 */
export function createDoor({ onCaller, onPhone = (c) => void c.stream.destroy(), onMoved = () => {}, log = () => {}, host = "0.0.0.0", againMs = AGAIN_MS }) {
  /** @type {import("node:child_process").ChildProcess | null} */
  let child = null;
  /** What it is to do, while it is on. @typedef {{ port: number, key: string, cert: string, secret: string }} Opened */
  /** @type {Opened | null} */
  let want = null;
  /** @type {readonly string[]} */
  let keys = [];
  /** @type {readonly import("./phone.js").Phone[]} */
  let phones = [];
  let listening = 0;
  let error = "";
  /** It could not listen: the port may be another program's. */
  let refused = false;
  let failed = 0;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;

  /** @param {number} port @param {string} [why] @param {boolean} [no]  it could not listen */
  const say = (port, why = "", no = false) => {
    if (listening === port && error === why && refused === no) return;
    listening = port;
    error = why;
    refused = no;
    onMoved();
  };
  /** The one before, until it is gone: no two listen at once. @type {Promise<unknown>} */
  let ending = Promise.resolve();
  const end = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    const c = child;
    child = null;
    if (c?.pid && c.exitCode === null && c.signalCode === null) ending = Promise.all([ending, new Promise((r) => c.once("exit", r))]);
    c?.kill();
    return ending;
  };
  /** @param {number} ms */
  const again = (ms) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void end().then(begin), ms);
    timer.unref?.();
  };
  const begin = () => {
    if (!want || child) return;
    const it = want;
    const since = Date.now();
    /** @param {string} why */
    const ended = (why) => {
      failed = Date.now() - since > STOOD_MS ? 0 : failed + 1;
      log("warn", `[link] the process that lets your machines in from anywhere ended${why ? ` (${why})` : ""}: it is started again`);
      say(0, "it is starting again");
      again(againMs[Math.min(Math.max(failed, 1), againMs.length) - 1]);
    };
    /** @type {import("node:child_process").ChildProcess} */
    let c;
    try {
      // Overlapped: Windows's ordinary pipe writes nothing while its other way is read.
      c = fork(CHILD, [], { env: envOf(), execArgv: ["--no-warnings"], stdio: ["ignore", "ignore", "pipe", "ipc", "overlapped"], windowsHide: true });
    } catch (/** @type {any} */ e) {
      return ended(String(e?.message || e));
    }
    child = c;
    let said = "";
    c.stderr?.on("data", (d) => (said = (said + d).slice(-2000)));
    const pipe = createCarrier({
      socket: /** @type {import("node:stream").Duplex} */ (c.stdio[4]),
      dialled: true,
      pingMs: 60_000,
      deadMs: Infinity,
      take: ({ key, phone, address, port, art, near }) =>
        phones.some(({ id }) => id === phone) ? (stream) => onPhone({ phone: String(phone), address: String(address), port: Number(port), art: art === 1, near: Number(near) || 0, stream })
        : (typeof key === "string" && keys.includes(key) ? (stream) => onCaller({ key, address: String(address), port: Number(port), stream }) : "that machine is let in no more"),
    });
    c.on("message", (/** @type {any} */ m) => {
      if (child !== c) return;
      if (m?.ready) c.send({ keys, phones, listen: { ...it, host } });
      else if (m?.listening) say(m.listening);
      else if (m?.failed) {
        say(0, m.failed === "in use" ? `port ${it.port} is in use by another program: choose another` : `it could not listen on port ${it.port}: ${m.failed}`, true);
        // It may be free by then.
        again(againMs[againMs.length - 1]);
      }
    });
    const gone = (/** @type {string} */ why) => {
      pipe.close("the door closed");
      if (child !== c) return;
      child = null;
      ended(why);
    };
    c.once("exit", (code) => gone(said.trim().split("\n").at(-1) || String(code ?? "a signal")));
    c.on("error", (e) => gone(e.message));
  };

  return {
    /** Where it listens, 0 for nowhere; why not, "" for no reason, and whether that is that it could not; its process, 0 for none. */
    state: () => ({ port: listening, error, refused, pid: child?.pid ?? 0 }),
    /** The keys let in, and the phones: one left out is hung up on. @param {readonly string[]} list @param {readonly import("./phone.js").Phone[]} [also] */
    admit(list, also = []) {
      if (JSON.stringify([list, also]) === JSON.stringify([keys, phones])) return;
      [keys, phones] = [[...list], [...also]];
      child?.connected && child.send({ keys, phones });
    },
    /** Listens at a port with the door's certificate and secret; asked for another, it is started anew. @param {Opened} o */
    async open(o) {
      if (want && child && want.port === o.port && want.key === o.key) return;
      want = o;
      failed = 0;
      await end();
      if (want !== o) return;
      say(0);
      begin();
    },
    /** Listens nowhere, and every machine that came in is hung up on. */
    async close() {
      want = null;
      await end();
      if (!want) say(0);
    },
  };
}

/** @typedef {ReturnType<typeof createDoor>} Door */
