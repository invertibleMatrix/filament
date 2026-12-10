// @ts-check
// A coding agent's program run once for a report it prints and ends (HarnessV3-ACP AC3-6): agy's `usage --json` for
// Antigravity (agy-usage.js), grok's `usage --json` for Grok Build (grok-usage.js). Each runs with what it starts held
// to its end: its time, its stop or an answer past what a report holds ends it with all it started, and a run that
// ends by itself leaves what it started running (agy's updater, which the next read finds where it is).

import { spawn } from "node:child_process";
import { killTree } from "../tools/kill-tree.js";

/** How much of its answer is read at most: a report is a few kilobytes. */
const ANSWER_MAX = 256 * 1024;
/** How much of what it writes to its errors is kept: their start, where a program says why, and their end. */
const ERRORS_MAX = 4096;
/** How long a run that ended waits for its pipes to close: what it started (agy's updater) may hold them open. */
const CLOSE_WAIT_MS = 1000;
/** How long a run Filament ended is given to go before it is ended by force; the read is over soon after. */
const END_WAIT_MS = 5000;
const WIN = process.platform === "win32";

/**
 * What a run came to: its exit code (null where it was ended), what it printed and its errors — their start and end
 * where they ran long.
 * @typedef {{ code: number | null, out: string, err: string }} Ran
 */

/**
 * A program started in `cwd` — `started` says whether it did, as soon as it does or can't — and run to its end
 * (`done`). Its stop (`signal`), its time (`waitMs`) or an answer past ANSWER_MAX ends it with what it started —
 * elsewhere than on Windows its process group, which holds what it starts —, and it fails once that end is carried out,
 * END_WAIT_MS later at the latest whatever it does: one that outlives its end is ended by force then. One that ends by
 * itself leaves what it started running. `program` and `what`: the program and its report in a failure's words ("agy",
 * "agy usage").
 * @param {string} file @param {string[]} args
 * @param {{ env: Record<string, string>, cwd: string, waitMs: number, signal?: AbortSignal, program: string, what: string }} o
 * @returns {{ started: Promise<boolean>, done: Promise<Ran> }}
 */
export function runReport(file, args, { env, cwd, waitMs, signal, program, what }) {
  /** @type {(yes: boolean) => void} */
  let began = () => {};
  /** @type {Promise<boolean>} */
  const started = new Promise((resolve) => (began = resolve));
  /** @type {Promise<Ran>} */
  const done = new Promise((resolve, reject) => {
    if (signal?.aborted) {
      began(false);
      return reject(signal.reason);
    }
    const child = spawn(file, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, detached: !WIN });
    child.once("spawn", () => began(true));
    /** @type {Buffer[]} */
    const out = [];
    let size = 0;
    let err = "";
    /** The start of its errors, once they ran past ERRORS_MAX: `err` keeps their end. @type {string | null} */
    let head = null;
    /** Why Filament ended it, where it did. @type {unknown} */
    let ended = null;
    /** @type {Promise<void>} */
    let killed = Promise.resolve();
    /** @type {ReturnType<typeof setTimeout> | null} */
    let harder = null;
    /** A signal to it and what it started: its process group, elsewhere than on Windows. @param {NodeJS.Signals} sig */
    const tell = (sig) => {
      try {
        if (!WIN && child.pid) process.kill(-child.pid, sig);
        else child.kill(sig);
      } catch {}
    };
    /** @param {unknown} why */
    const end = (why) => {
      if (ended) return;
      ended = why;
      killed = killTree(child, { direct: () => tell("SIGTERM") });
      harder = setTimeout(() => {
        tell("SIGKILL");
        harder = setTimeout(() => settle(() => reject(ended)), CLOSE_WAIT_MS);
      }, END_WAIT_MS);
    };
    const timer = setTimeout(() => end(new Error(`${what} gave no answer in ${Math.round(waitMs / 1000)} s`)), waitMs);
    const onStop = () => end(signal?.reason);
    signal?.addEventListener("abort", onStop, { once: true });
    child.stdout.on("data", (/** @type {Buffer} */ b) => {
      size += b.length;
      if (size > ANSWER_MAX) end(new Error(`${what} said more than ${ANSWER_MAX / 1024} KB`));
      else out.push(b);
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (/** @type {string} */ s) => {
      err += s;
      if (err.length <= ERRORS_MAX) return;
      head ??= err.slice(0, ERRORS_MAX / 2);
      err = err.slice(-ERRORS_MAX / 2);
    });
    child.stdout.on("error", () => {});
    child.stderr.on("error", () => {});
    let over = false;
    /** @param {() => void} fn */
    const settle = (fn) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      if (harder) clearTimeout(harder);
      signal?.removeEventListener("abort", onStop);
      child.stdout.destroy();
      child.stderr.destroy();
      fn();
    };
    child.on("error", (e) => {
      began(false);
      settle(() => reject(ended || new Error(`${program} couldn't start (${/** @type {any} */ (e).code || e.message})`)));
    });
    child.on("exit", (code) => {
      let read = false;
      const closed = () => {
        if (read) return;
        read = true;
        clearTimeout(wait);
        void killed.then(() => settle(() => (ended ? reject(ended) : resolve({ code, out: Buffer.concat(out).toString("utf8"), err: head === null ? err : `${head}\n…\n${err}` }))));
      };
      const wait = setTimeout(closed, CLOSE_WAIT_MS);
      child.once("close", closed);
    });
  });
  // Its failure is the caller's, read once it has waited for the start.
  done.catch(() => {});
  return { started, done };
}

/**
 * The first line of what a run wrote to its errors, for a failure's reason: 200 characters at most, "" where it wrote
 * none. @param {string} err
 */
export const firstLine = (err) => err.split(/\r?\n/).map((l) => l.trim()).find(Boolean)?.slice(0, 200) || "";
