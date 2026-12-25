// @ts-check
// The copies under way, each in a process of its own (copier.js): started at its first call, ended once nothing asked
// it for a while, started again as it was by the next call — after an end of its own, or Filament's, too: what a copy is
// opened with is kept beside its journal, in `<dataDir>/moves/<transfer>/`.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { copyFailure, failureHead, frameOf, frameReader, isTransfer } from "../../core/move-wire.js";
import { RUNTIME } from "../../core/runtime.js";
import { removeFileSync, removeTree } from "../../files/remove-tree.js";
import { replaceFileSync } from "../../files/replace-file.js";
import { BESIDE_STREAMS, STREAMS } from "./pump.js";

const CHILD = fileURLToPath(new URL("./copier.js", import.meta.url));
/** Where a transfer's own files are kept, in the data folder. */
export const MOVES_DIR = "moves";
/** What a copy was opened with, and its journal, in its folder. */
const OPENED = "copy.json";
const JOURNAL = "copy.sqlite";
/** How long a process is kept with nothing asked of it. */
const IDLE_MS = 2 * 60_000;
/** How often a copy is told of the pace it may keep. */
const PACE_MS = 1000;
/** The most of a process's last words that are kept, to say why it ended. */
const WORDS_MOST = 2000;

/**
 * What a copy's process is given of Filament's environment: what the system needs alone, never a key.
 * @returns {Record<string, string>}
 */
const envOf = () => {
  /** @type {Record<string, string>} */
  const env = { ELECTRON_RUN_AS_NODE: "1", TEMP: tmpdir(), TMP: tmpdir(), TMPDIR: tmpdir() };
  for (const k of ["SystemRoot", "SYSTEMROOT"]) if (process.env[k]) env[k] = String(process.env[k]);
  return env;
};

/**
 * What a copy is opened with. A source's `what`: its roots, what goes and stays besides the rules (scan.js); a
 * landing's: its roots in the order they are sent, each as it arrives and where it will stand. Of a project that stands on
 * both already, what changed `since` alone, put `into` the one here.
 * @typedef {{ role: "source", what: { roots: import("./scan.js").Root[], take?: string[], leave?: import("./scan.js").Left[], works?: string[], since?: import("./source.js").Since } }
 *   | { role: "landing", what: { roots: Record<string, import("./landing.js").LandingRoot>, into?: import("./put-in-place.js").Into } }} Opened
 * The other machine: by its addresses and the transfer's ticket there, or over the line it holds here (lines.js).
 * @typedef {{ ways: import("./far-side.js").Way[], machine: string, ticket: string } | { line: true }} Far
 * @typedef {{ onProgress?: (p: import("./pump.js").Progress) => void, onLink?: (up: boolean, why: string) => void, signal?: AbortSignal, passes?: number, paused?: () => boolean }} RunO
 */

/**
 * @param {{ dataDir: string, git?: (() => Promise<import("./scan.js").Git | null>) | null, busy?: () => boolean, idleMs?: number, log?: (level: string, line: string) => void, runtime?: import("../../core/runtime.js").Runtime,
 *   lines?: Pick<import("./lines.js").Lines, "end"> | null }} o
 *   `git`: the git that says what a project tracks, asked at each start and never kept: its environment may hold a key;
 *   `busy`: whether a chat works here now, which a copy then stands back for
 */
export function createCopiers({ dataDir, git = null, busy = () => false, idleMs = IDLE_MS, log = () => {}, runtime = RUNTIME, lines = null }) {
  const root = join(dataDir, MOVES_DIR);
  /** @typedef {{ child: import("node:child_process").ChildProcess, pipe: import("node:net").Socket, ready: Promise<void>, asks: Map<number, { done: (v: any) => void, fail: (e: any) => void, tell?: (m: any, body: Uint8Array) => void }>, idle: NodeJS.Timeout | null, gone: Promise<void>, since: number, stands: (() => boolean) | null }} Lane  `stands`: whether the copy it runs gets on no further for now */
  /** @type {Map<string, Lane>} */
  const lanes = new Map();
  let seq = 0;
  let stopped = false;

  const folderOf = (/** @type {string} */ transfer) => {
    if (!isTransfer(transfer)) throw copyFailure("no such transfer", "BAD");
    return join(root, transfer);
  };
  /** What a transfer's copy was opened with; null where it was not. @param {string} transfer @returns {Opened | null} */
  const openedOf = (transfer) => {
    const file = join(folderOf(transfer), OPENED);
    return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
  };

  /** @param {string} transfer @param {Opened} opened @param {boolean} [anew]  asked for now, not gone on with @returns {Lane} */
  const start = (transfer, opened, anew = false) => {
    // At the priority of everything else: on Windows one below it gets next to nothing while a build has every core, and
    // a chat is moved off a machine as it is that busy. What holds a copy back is its pace (`run`, pump.js).
    const child = spawn(runtime.execPath, ["--no-warnings", CHILD], {
      cwd: folderOf(transfer),
      env: envOf(),
      // Overlapped: Windows reads and writes such a pipe at once, where a plain one lets a read hold every write.
      stdio: ["ignore", "ignore", "pipe", "overlapped"],
      windowsHide: true,
    });
    const pipe = /** @type {import("node:net").Socket} */ (child.stdio[3]);
    /** @type {Lane} */
    const lane = { child, pipe, ready: Promise.resolve(), asks: new Map(), idle: null, gone: Promise.resolve(), since: Date.now(), stands: null };
    let words = "";
    child.stderr?.setEncoding("utf8").on("data", (d) => (words = (words + d).slice(-WORDS_MOST)));
    lane.gone = new Promise((done) => {
      const end = (/** @type {any} */ why) => {
        if (lanes.get(transfer) === lane) lanes.delete(transfer);
        if (lane.idle) clearTimeout(lane.idle);
        const last = words.trim().split("\n").pop() || "";
        if (lane.asks.size && !stopped) log("warn", `[move] a copy's process ended (${why})${last ? `: ${last}` : ""}`);
        for (const a of lane.asks.values()) a.fail(copyFailure("the copy's process ended", "ENDED"));
        lane.asks.clear();
        done();
      };
      child.once("error", (e) => end(e.message));
      child.once("exit", (code, signal) => end(code ?? signal));
    });
    /** @type {() => void} */
    let begun = () => {};
    const up = new Promise((/** @type {(v?: any) => void} */ r) => (begun = r));
    const read = frameReader((m, body) => {
      if (m.ready) return begun();
      const a = lane.asks.get(m.id);
      if (!a) return;
      if (m.progress || m.link || m.far) return a.tell?.(m, body);
      lane.asks.delete(m.id);
      rest(transfer, lane);
      if (m.failed) a.fail(copyFailure(m.failed.error, m.failed.code, m.failed.files, m.failed.more));
      else a.done({ head: m.head, body: body.length ? body : null });
    });
    pipe.on("data", (chunk) => {
      try {
        read(/** @type {Buffer} */ (chunk));
      } catch (/** @type {any} */ e) {
        // What it says cannot be followed any more: ended, all that was asked of it fails, and is asked of the next.
        words = String(e?.message || e);
        pipe.destroy();
        child.kill();
      }
    });
    pipe.on("error", () => {});
    lanes.set(transfer, lane);
    lane.ready = Promise.race([up, lane.gone]).then(() => tellOpen(lane, transfer, opened, anew));
    lane.ready.catch(() => {});
    return lane;
  };
  /** @param {Lane} lane @param {string} transfer @param {Opened} opened @param {boolean} anew */
  const tellOpen = async (lane, transfer, opened, anew) => {
    const what = opened.role === "source" ? { ...opened.what, git: (await git?.()) ?? null } : opened.what;
    await send(lane, { op: "open", file: join(folderOf(transfer), JOURNAL), role: opened.role, what, anew });
  };
  /** The process let go once nothing asked it for a while. @param {string} transfer @param {Lane} lane */
  const rest = (transfer, lane) => {
    if (lane.idle) clearTimeout(lane.idle);
    lane.idle = null;
    if (lane.asks.size) return;
    lane.idle = setTimeout(() => {
      if (lanes.get(transfer) === lane) lanes.delete(transfer);
      lane.pipe.destroy();
    }, idleMs);
    lane.idle.unref?.();
  };
  /** @param {Lane} lane @param {any} head @param {Uint8Array | null} [body] @param {(m: any, body: Uint8Array) => void} [tell] @returns {Promise<{ head: any, body: Buffer | null }>} */
  const send = (lane, head, body = null, tell) =>
    new Promise((done, fail) => {
      if (lane.child.exitCode !== null || lane.child.signalCode !== null || lane.pipe.destroyed) return fail(copyFailure("the copy's process ended", "ENDED"));
      const id = ++seq;
      if (lane.idle) clearTimeout(lane.idle);
      lane.idle = null;
      lane.asks.set(id, { done, fail, ...(tell ? { tell } : {}) });
      lane.pipe.write(frameOf({ ...head, id }, body));
    });
  /** A transfer's process, started as it was opened where none runs. @param {string} transfer */
  const laneOf = async (transfer) => {
    if (stopped) throw copyFailure("Filament is stopping", "ENDED");
    let lane = lanes.get(transfer);
    if (!lane) {
      const opened = openedOf(transfer);
      if (!opened) throw copyFailure("this copy is not open", "CLOSED");
      lane = start(transfer, opened);
    }
    await lane.ready;
    return lane;
  };
  /** @param {Lane | undefined} lane */
  const end = async (lane) => {
    if (!lane) return;
    lane.pipe.destroy();
    const late = setTimeout(() => lane.child.kill(), 5000);
    await lane.gone;
    clearTimeout(late);
  };

  return {
    openedOf,
    folderOf,
    /** Every transfer with a folder here, whichever side of it this machine is. @returns {string[]} */
    transfers: () => (existsSync(root) ? readdirSync(root).filter(isTransfer) : []),
    /** A transfer's copy opened, or opened again with what was chosen since: kept, so a later start has it. @param {string} transfer @param {Opened} opened */
    async open(transfer, opened) {
      const dir = folderOf(transfer);
      mkdirSync(dir, { recursive: true });
      const file = join(dir, OPENED);
      writeFileSync(`${file}.tmp`, JSON.stringify(opened), { flush: true });
      replaceFileSync(`${file}.tmp`, file);
      if (stopped) throw copyFailure("Filament is stopping", "ENDED");
      const lane = lanes.get(transfer);
      if (!lane) return start(transfer, opened, true).ready;
      await lane.ready.catch(() => {});
      await tellOpen(lane, transfer, opened, true);
    },
    /** One call of the side it holds (sides.js). @param {string} transfer @param {any} head @param {Uint8Array | null} [body] */
    call: async (transfer, head, body = null) => send(await laneOf(transfer), { op: "call", head }, body),
    /**
     * The copy made with the side on the other machine: until both hold the same, or files keep changing. A stop
     * leaves what came, for the next run to go on from. `paused`: asked every second: nothing is sent while it says so.
     * @param {string} transfer @param {Far} far @param {RunO} [o]
     * @returns {Promise<import("./pump.js").Copied>}
     */
    async run(transfer, far, { onProgress = () => {}, onLink = () => {}, signal, passes, paused = () => false } = {}) {
      const lane = await laneOf(transfer);
      const halt = () => void send(lane, { op: "halt" }).catch(() => {});
      signal?.throwIfAborted();
      signal?.addEventListener("abort", halt, { once: true });
      const now = () => (paused() ? 0 : busy() ? BESIDE_STREAMS : STREAMS);
      let streams = now();
      const pacing = setInterval(() => {
        if (now() === streams) return;
        streams = now();
        void send(lane, { op: "pace", streams }).catch(() => {});
      }, PACE_MS);
      pacing.unref?.();
      const ended = new AbortController();
      let away = false;
      lane.stands = () => away || paused();
      const linked = (/** @type {boolean} */ up, /** @type {string} */ why) => {
        away = !up;
        onLink(up, why);
      };
      const there = "line" in far ? lines?.end({ transfer, onLink: linked, signal: signal ? AbortSignal.any([signal, ended.signal]) : ended.signal }) : null;
      /** A call the copy has for a machine that holds its line here, taken to it. @param {any} m @param {Uint8Array} body */
      const relayed = (m, body) =>
        void (there ? there(m.head, body.length ? body : null) : Promise.reject(copyFailure("that machine holds no line here", "NO_WAY")))
          .then((r) => send(lane, { op: "heard", n: m.far, head: r.head }, r.body), (e) => send(lane, { op: "heard", n: m.far, failed: failureHead(e) }))
          .catch(() => {}); // the copy's process ended: it is asked for again as the copy is
      try {
        return (await send(lane, { op: "run", far: { ...far, transfer }, book: dataDir, streams, ...(passes ? { passes } : {}) }, null, (m, body) => (m.far ? relayed(m, body) : m.progress ? onProgress(m.progress) : linked(m.link.up, m.link.why)))).head;
      } finally {
        lane.stands = null;
        ended.abort(copyFailure("the copy ended", "ENDED"));
        clearInterval(pacing);
        signal?.removeEventListener("abort", halt);
      }
    },
    /**
     * A transfer's process ended, and none begun for what is asked of it still, till it is opened again: from here on
     * nothing of it writes in the folders it was copied into. @param {string} transfer
     */
    async shut(transfer) {
      removeFileSync(join(folderOf(transfer), OPENED));
      await end(lanes.get(transfer));
    },
    /** …and its files here gone: its journal, never what was copied. @param {string} transfer */
    async drop(transfer) {
      await this.shut(transfer);
      await removeTree(folderOf(transfer), { tries: 5, delayMs: 200 });
    },
    /** Since when each copy at work here is: one that is paused, or whose other machine does not answer, is not. */
    working: () => [...lanes.values()].filter((l) => l.asks.size && !l.stands?.()).map((l) => l.since),
    /** The process ids under way, for a look at what they cost. */
    pids: () => [...lanes.values()].map((l) => l.child.pid),
    async stop() {
      stopped = true;
      await Promise.all([...lanes.values()].map(end));
    },
  };
}

/** @typedef {ReturnType<typeof createCopiers>} Copiers */
