// @ts-check
// A read-only snapshot of the turns named by the request. No model, file reattachment or network calls run here.
import { parentPort } from "node:worker_threads";
import { DatabaseSync } from "node:sqlite";
import { mediaIn } from "../../core/media.js";
import { openText } from "../../services/memory/archive-body.js";
import { createBlockWeights, estimateTokens } from "../../core/tokens.js";
import { textOfMessage } from "../../core/messages.js";
import { compose } from "./compose.js";
import { copyWindow, earlierOf, summaryPieces, transcriptTokens } from "./compaction.js";
import { foldMarksOf, marked } from "./shapes.js";
import { afterSummaryCandidates } from "./reattach.js";

/** @param {any} job */
async function weigh({ file, messages, turns, compactions, args, forms, owed, previous }) {
  const db = file ? new DatabaseSync(file, { readOnly: true }) : null;
  const names = new WeakMap();
  const live = new Set();
  try {
    const read = db?.prepare("SELECT body FROM messages WHERE hash = ?");
    /** @param {string} hash */
    const open = (hash) => {
      if (!hash) return null;
      const msg = JSON.parse(read ? openText(/** @type {Uint8Array} */ (read.get(hash)?.body), null) : messages.get(hash));
      if (Array.isArray(msg.content)) msg.content.forEach((/** @type {any} */ b, /** @type {number} */ i) => {
        if (b && typeof b === "object") {
          const name = `${hash}:${i}`;
          names.set(b, name);
          live.add(name);
        }
      });
      return msg;
    };
    for (const t of turns) {
      if (!t.hashes) continue;
      t.user = open(t.hashes[0]);
      t.work = t.hashes.slice(1, -1).map(open);
      t.final = open(t.hashes.at(-1));
      if (mediaIn({ messages: [t.user, ...t.work, t.final] }).length) return null;
    }
  } finally {
    db?.close();
  }

  const { head, fromN } = copyWindow(turns, compactions);
  const inWindow = turns.filter((/** @type {any} */ t) => t.n >= fromN);
  const lead = head ? earlierOf(head) : null;
  const kept = new Map(/** @type {[string,any][]} */ (previous?.blocks || []));
  for (const name of kept.keys()) if (!live.has(name)) kept.delete(name);
  const weights = createBlockWeights(b => names.get(b), kept);
  const run = async (/** @type {any[]} */ list, seed = {}) =>
    (await compose({ ...args, ...seed, turns: list, compactions, weights })).report;
  const current = await run(turns);
  /** @type {Record<string,any>} */
  const copies = {};
  for (const form of forms) {
    copies[form.form] = form.form === current.form && form.results === current.results && args.recall !== false ? current : await run(turns, { ...form, recall: true });
  }
  const marks = foldMarksOf(inWindow);
  const last = inWindow.at(-1);
  // The rolling hash includes every byte through the end of the turn. Keep the unrounded sums and the
  // unfinished run at each join so the next turn costs exactly what one fresh transcript would.
  const joined = new Map(/** @type {[string, {n: number, tail: string}][]} */ (previous?.joined || []));
  const transcript = {
    whole: transcriptTokens(summaryPieces(lead, inWindow), joined),
    folded: transcriptTokens(summaryPieces(lead, inWindow, true), joined),
  };
  return {
    current, forms: copies,
    folded: marks.length ? await run(marked(turns, marks)) : current,
    transcript,
    parts: { blocks: [...kept], joined: [...joined].filter(([, v]) => v.tail.length <= 128).slice(-2 * (inWindow.length + 1)) },
    candidates: afterSummaryCandidates(turns, last.n, head, { owed }),
    finalTokens: last.final ? estimateTokens(textOfMessage(last.final)) : 0,
  };
}

parentPort?.once("message", async (job) => parentPort?.postMessage(await weigh(job)));
