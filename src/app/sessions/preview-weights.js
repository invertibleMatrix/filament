// @ts-check
import { Worker } from "node:worker_threads";
import { sha256 } from "../../core/hash.js";
import { ADAPTER_VERSION } from "../../core/turn-adapter.js";
import { VIEW_VERSION } from "../../core/fold.js";
import { breather } from "../../core/breather.js";
import { copyWindow, isInstantFold, isPointer, windowFrom } from "./compaction.js";
import { FOLD_BACK_TURNS, summaryWindow, writtenHead } from "./instant-fold.js";

// Bump for changes to estimation, composition or transcript rules outside the renderer versions.
const RECIPE = JSON.stringify([2, VIEW_VERSION, ADAPTER_VERSION]);

/** @type {(() => void)[]} */
const waiting = [];
let busy = 0;
/** @param {any} job */
async function calculate(job) {
  if (busy === 2) await new Promise(/** @param {(v?: any) => void} resolve */ (resolve) => waiting.push(resolve));
  else busy++;
  try {
    return await new Promise((resolve, reject) => {
      const worker = new Worker(new URL("./preview-worker.js", import.meta.url), { execArgv: ["--no-warnings"] });
      worker.once("message", resolve);
      worker.once("error", reject);
      worker.once("exit", () => resolve(null));
      try {
        worker.postMessage(job);
      } catch (e) {
        void worker.terminate();
        reject(e);
      }
    });
  } finally {
    const next = waiting.shift();
    if (next) next();
    else busy--;
  }
}

/** @type {WeakMap<object, Map<string, Promise<any>>>} */
const weighing = new WeakMap();

/** Tiny copies are faster to compose directly. A single large turn still belongs off the server thread.
 * For an early question, short exchanges with no work to fold still need the ordinary savings check.
 * @param {any} archive @param {any[]} turns @param {{ question?: boolean }} [options] */
export function largeCopy(archive, turns, { question = false } = {}) {
  const byCount = !question || turns.some(t => t.workCount > 0);
  if (byCount && turns.length >= 16) return true;
  const hashes = turns.flatMap(t => t.messageHashes ?? []);
  return (byCount && hashes.length >= 100) || (hashes.length > 0 && archive.messageBytes(hashes) >= 256 * 1024);
}

/** Share just the finished history. A writer, price, file permission or cache clock is always looked up live.
 * @param {any} archive @param {any} chain @param {any[]} turns @param {any[]} compactions
 * @param {any} args @param {any[]} forms @param {number} budget  the most an instant fold keeps (instant-fold.js) @param {Function} log */
export async function previewWeights(archive, chain, turns, compactions, args, forms, budget, log) {
  if (!args || !archive.previewWeights) return null;
  const { head, fromN } = copyWindow(turns, compactions);
  if (!largeCopy(archive, summaryWindow(turns, compactions).inWindow)) return null;
  // A fold made now stands on the last summary written, whatever fold or pointer heads the copy: it reads every turn
  // since that summary, as the next summary does after a fold, and some from before it.
  const base = isInstantFold(head) || isPointer(head) ? writtenHead(compactions) : head;
  const from = Math.min(fromN, windowFrom(turns, base));
  const rows = [];
  const breathe = breather();
  for (const t of turns) {
    // A turn adapted, cut, retyped or still in progress requires the regular composer and its live getters.
    const active = t.n >= from;
    if (active && (!t.finished || !t.messageHashes || t.meta?.retyped?.length)) return null;
    rows.push({ n: t.n, turnId: t.turnId, meta: t.meta, summary: t.summary, model: t.model, finished: t.finished, hashes: active || (t.finished && t.n >= from - FOLD_BACK_TURNS) ? t.messageHashes ?? null : null });
    await breathe();
  }
  const input = { turns: rows, compactions: [...(base && base !== head ? [base] : []), ...(head ? [head] : [])], args, forms, budget, owed: Object.keys(chain.meta?.letters?.asks || {}) };
  const stamp = sha256(JSON.stringify([RECIPE, chain.id, input]));
  const running = weighing.get(archive) ?? new Map();
  weighing.set(archive, running);
  if (running.has(stamp)) return running.get(stamp);
  const answer = (async () => {
    const saved = archive.previewWeights(chain.id, stamp);
    if (saved) return saved;
    // Only unencrypted archives on disk can be read directly. Never pass the archive key into a worker.
    const file = !archive.key && archive.file !== ":memory:" ? archive.file : null;
    const messages = new Map();
    if (!file) {
      const hashes = rows.flatMap(t => t.hashes ?? []);
      for (let i = 0; i < hashes.length; i += 16) {
        for (const [hash, text] of archive.messageTexts(hashes.slice(i, i + 16))) messages.set(hash, text);
        await breathe();
      }
    }
    const previous = archive.previewParts(chain.id, RECIPE);
    const result = await calculate({ ...input, file, messages, previous });
    if (!result) return null;
    const { parts, ...values } = result;
    archive.keepPreviewWeights(chain.id, stamp, values, RECIPE, parts);
    return values;
  })().catch((e) => {
    log("warn", `sessions: ${chain.id}: preview weights unavailable; composing directly (${e.message})`);
    return null;
  }).finally(() => running.delete(stamp));
  running.set(stamp, answer);
  return answer;
}
