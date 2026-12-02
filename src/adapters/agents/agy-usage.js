// @ts-check
// Antigravity's plan quota (HarnessV3-ACP AC3-6), as agy reports it itself. agy says nothing of its plan's quota over
// ACP; from 1.5.22 its own `agy usage --json` prints each group of models with its weekly and 5-hour limits (read live
// on 12-03), which Filament runs and reads (core/agent-limits.js `agyQuotaWindows`). Filament reads nothing of agy's
// sign-in and asks Google nothing itself. The command takes no folder of its own (neither `--gemini-dir` nor
// `--app-data-dir`), so it reports the computer's main Google sign-in alone. Run outside ACP, agy starts its own
// updater whatever its variables say, and the updater replaces the program it ran from where Google's feed names a
// newer one: a program Filament installed runs here from a hard link of its own beside it (`usageLink`), which the
// updater may replace and the next read makes again, so the program Filament vetted is never what it replaces.

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFile, link, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { agyQuotaWindows } from "../../core/agent-limits.js";
import { killTree } from "../tools/kill-tree.js";
import { agentEnv, resolveAgentCommand } from "./agent-process.js";

/** What agy is run with: its report of the plan's quota, as JSON. */
export const USAGE_ARGS = Object.freeze(["usage", "--json"]);
/** The longest a report is waited for: agy gives it within a second. */
export const USAGE_WAIT_MS = 30_000;
/** How much of its answer is read at most: a report is a few kilobytes. */
const ANSWER_MAX = 256 * 1024;
/** How much of what it writes to its errors is kept: their end, for a failure's reason. */
const ERRORS_MAX = 4096;
/** How long a report that ended waits for its pipes to close: the updater agy starts may hold them open. */
const CLOSE_WAIT_MS = 1000;
/** agy's words where nobody is signed in: "Please sign in to view account usage." */
const SIGN_IN = /\bsign in\b/i;
/** The folder beside a version's program that holds the name a report runs it by. */
const APART = "usage";

/**
 * agy's report of its plan's quota: the plan's windows, or nobody signed in with Google on this computer.
 * @typedef {{ signedIn: true, windows: import("../../core/agent-limits.js").PlanWindow[] } | { signedIn: false }} AgyUsage
 */

/**
 * The copies made in place of a link, by their path: each and the program as they stood once it was made, by which
 * one the updater replaced is known. A copy made before Filament started is made again.
 * @type {Map<string, string>}
 */
const copies = new Map();

/** A file as compared: its volume and number, its size and last write. @param {import("node:fs").BigIntStats} s */
const stateOf = (s) => `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}`;

/**
 * Whether the file at `at` is the program, as a report runs it: a hard link of it — the same file on the same
 * volume — or the copy of it this Filament made, both unchanged since.
 * @param {string} at @param {import("node:fs").BigIntStats} program
 */
async function isProgram(at, program) {
  const s = await stat(at, { bigint: true }).catch(() => null);
  if (!s) return false;
  // A volume that numbers no file (FAT's) says nothing by its numbers; it takes no link either.
  if (s.ino !== 0n && s.dev === program.dev && s.ino === program.ino) return true;
  return copies.get(at) === `${stateOf(s)}|${stateOf(program)}`;
}

/**
 * The name a report runs a program Filament installed by: a hard link of it in its version's folder
 * (`<version>/usage/<its name>`), made again where it no longer is the program — agy's updater moves it aside and
 * writes the newer program in its place —, and a copy where the volume refuses a link. What the updater left there
 * goes as it is made again, but for a file still running, which a later read takes. Throws where it can't be made.
 * @param {string} program  the program as installed @param {string} folder  its version's folder
 * @param {{ link?: (from: string, to: string) => Promise<void> }} [o]  `link`: a test's stand-in for the volume's
 * @returns {Promise<string>}
 */
export async function usageLink(program, folder, { link: linkTo = link } = {}) {
  const at = join(folder, APART, basename(program));
  const vetted = await stat(program, { bigint: true });
  if (await isProgram(at, vetted)) return at;
  const dir = dirname(at);
  await mkdir(dir, { recursive: true });
  for (const name of await readdir(dir)) await rm(join(dir, name), { recursive: true, force: true }).catch(() => {});
  const made = `${at}.${randomBytes(4).toString("hex")}.new`;
  let copied = false;
  try {
    await linkTo(program, made);
  } catch (e) {
    // The volume refuses it (FAT's, a share's, a file of too many names, each in its own code); the program gone is
    // no refusal of the volume's.
    if (/** @type {any} */ (e)?.code === "ENOENT") throw e;
    await copyFile(program, made);
    copied = true;
  }
  try {
    await rename(made, at);
  } catch (e) {
    await rm(made, { force: true }).catch(() => {});
    // Another read made it meanwhile.
    if (await isProgram(at, vetted)) return at;
    throw e;
  }
  if (copied) copies.set(at, `${stateOf(await stat(at, { bigint: true }))}|${stateOf(vetted)}`);
  else copies.delete(at);
  return at;
}

/**
 * A program run to its end: its exit code (null where it was ended), what it printed and the end of its errors. Its
 * stop (`signal`), its time (`waitMs`) or an answer past ANSWER_MAX ends it with what it started, and it fails once
 * that end is carried out.
 * @param {string} file @param {string[]} args @param {Record<string, string>} env @param {number} waitMs
 * @param {AbortSignal | undefined} signal
 * @returns {Promise<{ code: number | null, out: string, err: string }>}
 */
function ran(file, args, env, waitMs, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const child = spawn(file, args, { env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    /** @type {Buffer[]} */
    const out = [];
    let size = 0;
    let err = "";
    /** Why Filament ended it, where it did. @type {unknown} */
    let ended = null;
    /** @type {Promise<void>} */
    let killed = Promise.resolve();
    /** @param {unknown} why */
    const end = (why) => {
      if (ended) return;
      ended = why;
      killed = killTree(child);
    };
    const timer = setTimeout(() => end(new Error(`agy usage gave no answer in ${Math.round(waitMs / 1000)} s`)), waitMs);
    const onStop = () => end(signal?.reason);
    signal?.addEventListener("abort", onStop, { once: true });
    child.stdout.on("data", (/** @type {Buffer} */ b) => {
      size += b.length;
      if (size > ANSWER_MAX) end(new Error(`agy usage said more than ${ANSWER_MAX / 1024} KB`));
      else out.push(b);
    });
    child.stderr.on("data", (/** @type {Buffer} */ b) => void (err = (err + b).slice(-ERRORS_MAX)));
    child.stdout.on("error", () => {});
    child.stderr.on("error", () => {});
    let over = false;
    /** @param {() => void} fn */
    const settle = (fn) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onStop);
      child.stdout.destroy();
      child.stderr.destroy();
      fn();
    };
    child.on("error", (e) => settle(() => reject(ended || new Error(`agy couldn't start (${/** @type {any} */ (e).code || e.message})`))));
    child.on("exit", (code) => {
      let read = false;
      const done = () => {
        if (read) return;
        read = true;
        clearTimeout(wait);
        void killed.then(() => settle(() => (ended ? reject(ended) : resolve({ code, out: Buffer.concat(out).toString("utf8"), err }))));
      };
      const wait = setTimeout(done, CLOSE_WAIT_MS);
      child.once("close", done);
    });
  });
}

/**
 * agy's report of its plan's quota (`<program> usage --json`), run with the account's launch environment: a program
 * Filament installed from its own name beside it (`usageLink`), any other as it is — the person's own agy, whose
 * updater is theirs. `waitMs` at most; its stop (`signal`) ends it with what it started. What it says is never
 * logged. → the plan's windows, or nobody signed in (it exits 1 in its sign-in words); throws, in a short reason,
 * where it failed.
 * @param {{ command: string, installed?: { program: string, folder: string } | null, env?: Record<string, unknown>,
 *   envRemove?: unknown, waitMs?: number, signal?: AbortSignal }} o
 * @returns {Promise<AgyUsage>}
 */
export async function readAgyUsage({ command, installed = null, env = {}, envRemove = [], waitMs = USAGE_WAIT_MS, signal }) {
  const program = installed
    ? await usageLink(installed.program, installed.folder).catch((e) => {
        throw new Error(`the link agy reports from couldn't be made (${e?.code || e?.message || e})`);
      })
    : command;
  signal?.throwIfAborted();
  const launch = agentEnv(env, envRemove).env;
  const run = resolveAgentCommand(program, [...USAGE_ARGS], launch);
  const { code, out, err } = await ran(run.file, run.args, launch, waitMs, signal);
  if (code === 0) {
    let answer;
    try {
      answer = JSON.parse(out);
    } catch {
      throw new Error("agy usage's answer wasn't JSON");
    }
    const data = answer?.command?.data;
    if (!Array.isArray(data?.groups)) throw new Error("agy usage's answer named no quota");
    return { signedIn: true, windows: agyQuotaWindows(data) };
  }
  if (code === 1 && SIGN_IN.test(err)) return { signedIn: false };
  const said = err.split(/\r?\n/).map((l) => l.trim()).find(Boolean)?.slice(0, 200) || "";
  throw new Error(`agy usage failed (${code == null ? "it was ended" : `exit code ${code}`})${said ? `: ${said}` : ""}`);
}
