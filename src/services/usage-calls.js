// @ts-check
// Every finished call's own figures, a line each, by the day it began (`usage-calls/2026-12-26.jsonl`). The daily store
// keeps a day's sums, which answer for whole days alone; a span that begins or ends at a minute, or that asks for one
// account's hours, is counted from these lines (services/usage-span.js). A line is what the daily store's `add` reads of
// a record and nothing a call said: no prompt, no reply. Kept as long as the days are.
// The calls from before this file was kept have their times in the request log, as far back as it goes: read on a thread
// of its own (usage-calls-fill.js) when a span first asks for a day whose lines are fewer than its calls.
import { appendFile, mkdir, readdir, unlink } from "node:fs/promises";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { replaceFileSync } from "../files/replace-file.js";
import { mayWrite } from "../files/write-fence.js";
import { KEEP_DAYS, localDay } from "./daily-usage.js";

export const CALLS_DIR = "usage-calls";
/** Says when the request log was last read for calls whose lines are missing: of the days before, it gave what it had. */
const FILLED = "filled.json";
/** How long lines are held before they are appended together; and how long where they could not be. */
const APPEND_MS = 1500;
const APPEND_AGAIN_MS = 30_000;
/** Where no file is written, how many days' lines memory holds. */
const DAYS_IN_MEMORY = 2;
/** How long a read of the log that failed is left alone. */
const RETRY_MS = 10 * 60_000;
/** How soon the log may be read again for a day that was not over when it last was. */
const REFILL_MS = 6 * 60 * 60_000;

/**
 * A call's line, in few letters: a busy day has thousands. `i` its id, `t` when it began (epoch ms), `u` its upstream,
 * `m` the upstream's model, `a` the model asked for where that is another name, `s` its status where not ok, `k` its
 * tokens (`TOKENS`' order, the zeros at the end left out), `n` the prompt tokens whose cache numbers were said (`true`:
 * all), `c` paid, `l` list price, `v` what the cache saved, `p` a plan's, `f` to the first byte, `d` in all, `g` a
 * coding agent's turn, `e` its tokens are an estimate, `w` who asked, `j` its project, `r` what memory made it for.
 * @typedef {{ i: string, t: number, u?: string, m?: string, a?: string, s?: string, k?: number[], n?: true | number,
 *   c?: number, l?: number, v?: number, p?: 1, f?: number, d?: number, g?: 1, e?: 1, w?: string, j?: string, r?: string }} CallRow
 */
const TOKENS = ["input", "output", "cacheRead", "cacheWrite", "thinking", "cacheWrite30m", "cacheWrite1h", "cacheWrite12h"];

/** @param {any} v */
const dollars = (v) => (typeof v === "number" ? Math.round(v * 1e9) / 1e9 : null);

/**
 * A finished record as its line. @param {any} rec @param {{ client?: string | null, project?: string | null } | null} [who]
 * @returns {CallRow}
 */
export function rowOf(rec, who = null) {
  const k = TOKENS.map((name) => Number(rec.tokens?.[name]) || 0);
  while (k.length && !k[k.length - 1]) k.pop();
  const seen = rec.tokens?.cacheSeen;
  const model = rec.upstreamModel || rec.model;
  /** @type {Record<string, any>} */
  const row = {
    i: String(rec.id),
    t: new Date(rec.ts).getTime(),
    u: rec.upstream,
    m: model,
    a: rec.model && rec.model !== model ? rec.model : undefined,
    s: rec.status === "ok" ? undefined : rec.status,
    k: k.length ? k : undefined,
    n: seen === true || (typeof seen === "number" && seen > 0) ? seen : undefined,
    c: dollars(rec.cost),
    l: dollars(rec.listCost),
    v: dollars(rec.cacheSaved),
    p: rec.billing === "plan" ? 1 : undefined,
    f: rec.ttftMs,
    d: rec.totalMs,
    g: rec.acp ? 1 : undefined,
    e: rec.estimatedTokens ? 1 : undefined,
    w: who?.client,
    j: who?.project,
    r: rec.memoryFor ? String(rec.memoryFor.purpose || "") : undefined,
  };
  for (const key of Object.keys(row)) if (row[key] == null) delete row[key];
  return /** @type {CallRow} */ (row);
}

/** A line as the record the daily store counts. @param {CallRow} row */
export const recordOf = (row) => ({
  id: row.i,
  ts: row.t,
  status: row.s || "ok",
  upstream: row.u,
  upstreamModel: row.m,
  model: row.a || row.m,
  tokens: { ...Object.fromEntries((row.k || []).map((n, at) => [TOKENS[at], n])), ...(row.n != null ? { cacheSeen: row.n } : {}) },
  cost: row.c,
  listCost: row.l,
  cacheSaved: row.v,
  billing: row.p ? "plan" : "metered",
  ttftMs: row.f,
  totalMs: row.d,
  acp: !!row.g,
  estimatedTokens: !!row.e,
  who: { client: row.w, project: row.j },
  ...(row.r != null ? { memoryFor: { purpose: row.r } } : {}),
});

/** The lines of a file that hold a call each; one torn by a crash is passed over. @param {string} text @returns {CallRow[]} */
function rowsIn(text) {
  const out = [];
  for (const line of text.split("\n")) {
    if (!line) continue;
    try {
      const row = JSON.parse(line);
      if (row?.i && row.t > 0) out.push(row);
    } catch {}
  }
  return out;
}

export class UsageCalls {
  /**
   * @param {{ dataDir?: string | null, persist?: boolean, logPath?: () => string | null,
   *   log?: ((level: string, msg: string) => void) | null }} [o]  `logPath`: the request log, for the calls from before
   */
  constructor({ dataDir = null, persist = true, logPath = () => null, log = null } = {}) {
    this.dir = dataDir ? join(dataDir, CALLS_DIR) : null;
    this.persist = persist && !!dataDir;
    this.log = log;
    this.#logPath = logPath;
  }
  #logPath;
  /** Lines no file has yet, by day; `#going`, those an append is writing now. @type {Map<string, CallRow[]>} */
  #held = new Map();
  /** @type {Map<string, CallRow[]>} */
  #going = new Map();
  /** @type {NodeJS.Timeout | null} */
  #timer = null;
  /** The appends and the one rewrite of days, each after the other. @type {Promise<unknown>} */
  #chain = Promise.resolve();
  /** The days this process has appended to. @type {Set<string>} */
  #begun = new Set();
  /** The day the old files were last looked at. */
  #swept = "";
  /** @type {Promise<void> | null} */
  #filling = null;
  #failedAt = 0;
  /** When the log was last read for missing lines, epoch ms: 0 never, null not looked at yet. @type {number | null} */
  #filledAt = null;

  /** @param {any} rec  a finished record @param {{ client?: string | null, project?: string | null } | null} [who] */
  add(rec, who = null) {
    if (!rec?.id || !rec.ts || rec.status === "pending") return;
    const row = rowOf(rec, who);
    const day = localDay(new Date(row.t));
    const rows = this.#held.get(day);
    if (rows) rows.push(row);
    else this.#held.set(day, [row]);
    if (!this.persist) {
      for (const old of [...this.#held.keys()].sort().slice(0, -DAYS_IN_MEMORY)) this.#held.delete(old);
      return;
    }
    this.#appendIn(APPEND_MS);
  }
  /** @param {number} ms */
  #appendIn(ms) {
    if (this.#timer) return;
    this.#timer = setTimeout(() => this.flush(), ms);
    this.#timer.unref?.();
  }

  /** Every line so far in its file. */
  flush() {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    if (this.persist && this.#held.size) this.#chain = this.#chain.then(() => this.#append());
    return this.#chain;
  }
  async #append() {
    if (!this.#held.size) return;
    const dir = /** @type {string} */ (this.dir);
    this.#going = this.#held;
    this.#held = new Map();
    for (const [day, rows] of this.#going)
      try {
        mayWrite();
        await mkdir(dir, { recursive: true });
        // The first of this process begins a line of its own: a crash may have left the file's last one torn, as an
        // append that failed may.
        const start = this.#begun.has(day) ? "" : "\n";
        this.#begun.delete(day);
        await appendFile(join(dir, `${day}.jsonl`), start + rows.map((r) => `${JSON.stringify(r)}\n`).join(""));
        this.#begun.add(day);
      } catch (/** @type {any} */ e) {
        this.log?.("warn", `could not write ${CALLS_DIR}/${day}.jsonl: ${e?.message || e}`);
        // Held for the next append: a line that did reach the file is the same call again, counted once.
        this.#held.set(day, [...rows, ...(this.#held.get(day) || [])]);
        this.#appendIn(APPEND_AGAIN_MS);
      }
    this.#going = new Map();
    await this.#sweep();
  }
  /** The days past the newest `KEEP_DAYS` go, looked at once a day. */
  async #sweep() {
    const today = localDay();
    if (this.#swept === today) return;
    this.#swept = today;
    const dir = /** @type {string} */ (this.dir);
    const days = (await readdir(dir).catch(() => /** @type {string[]} */ ([]))).filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort();
    for (const f of days.slice(0, -KEEP_DAYS)) await unlink(join(dir, f)).catch(() => {});
  }

  /** A day's calls as they stand now, the oldest first, each once. @param {string} day @returns {CallRow[]} */
  rowsOf(day) {
    /** @type {Map<string, CallRow>} */
    const rows = new Map();
    let kept = "";
    if (this.dir)
      try {
        kept = readFileSync(join(this.dir, `${day}.jsonl`), "utf8");
      } catch {}
    for (const r of [...rowsIn(kept), ...(this.#going.get(day) || []), ...(this.#held.get(day) || [])]) rows.set(r.i, r);
    return [...rows.values()].sort((a, b) => a.t - b.t);
  }

  /**
   * Whether the request log may hold calls of a day that its file does not: the calls from before the file was kept, and
   * those since that never reached it — a crash, days run on a version that kept none. A day that was over when the log
   * was last read got what there was.
   * @param {number} dayEnd  the first moment past the day, epoch ms
   */
  mayFill(dayEnd) {
    if (!this.persist || !this.#logPath() || Date.now() - this.#failedAt <= RETRY_MS) return false;
    if (this.#filledAt == null)
      try {
        this.#filledAt = Date.parse(JSON.parse(readFileSync(join(/** @type {string} */ (this.dir), FILLED), "utf8")).at) || 0;
      } catch {
        this.#filledAt = 0;
      }
    return !this.#filledAt || (dayEnd > this.#filledAt && Date.now() - this.#filledAt > REFILL_MS);
  }
  /** The calls whose lines are missing, read from the request log into their days' files. */
  fill() {
    if (!this.#filling) this.#filling = this.#fill().finally(() => (this.#filling = null));
    return this.#filling;
  }
  async #fill() {
    try {
      /** @type {Record<string, CallRow[]>} */
      const days = await new Promise((resolve, reject) => {
        const worker = new Worker(new URL("./usage-calls-fill.js", import.meta.url), { workerData: { log: this.#logPath() }, execArgv: ["--no-warnings"] });
        worker.unref();
        worker.on("message", resolve);
        worker.on("error", reject);
        worker.on("exit", () => reject(new Error("its reader ended early")));
      });
      this.#chain = this.#chain.then(async () => {
        const dir = /** @type {string} */ (this.dir);
        mayWrite();
        await mkdir(dir, { recursive: true });
        for (const [day, before] of Object.entries(days)) {
          const file = join(dir, `${day}.jsonl`);
          // What is kept already stands: the log's line says the same call again.
          const rows = new Map(before.map((r) => [r.i, r]));
          for (const r of rowsIn(existsSync(file) ? readFileSync(file, "utf8") : "")) rows.set(r.i, r);
          writeFileSync(`${file}.tmp`, [...rows.values()].sort((a, b) => a.t - b.t).map((r) => `${JSON.stringify(r)}\n`).join(""), { flush: true });
          replaceFileSync(`${file}.tmp`, file);
        }
        const at = new Date();
        writeFileSync(join(dir, FILLED), JSON.stringify({ at: at.toISOString(), days: Object.keys(days).length }));
        this.#filledAt = at.getTime();
      });
      await this.#chain;
    } catch (/** @type {any} */ e) {
      this.#failedAt = Date.now();
      this.#chain = this.#chain.catch(() => {});
      this.log?.("warn", `the request log could not be read for the times of earlier calls: ${e?.message || e}`);
    }
  }
}
