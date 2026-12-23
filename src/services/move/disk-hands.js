// @ts-check
// Several of the copier's hands on the disk (disk-worker.js) as one: a unit is given to the hand that is free, or waits
// for one. A hand that ends takes its unit's answer with it, said as an error, and another stands in for it.
import { Worker } from "node:worker_threads";

const WORKER = new URL("./disk-worker.js", import.meta.url);

/** @param {"read" | "write"} role @param {number} most  how many hands */
export function createHands(role, most) {
  /** @typedef {{ worker: Worker, job: Job | null }} Hand  @typedef {{ m: any, transfer: any[], done: (v: any) => void, fail: (e: any) => void }} Job */
  /** @type {Set<Hand>} */
  const hands = new Set();
  /** @type {Job[]} */
  const waiting = [];
  let closed = false;
  let seq = 0;

  /** @param {Hand} h @param {Job} job */
  const give = (h, job) => {
    h.job = job;
    h.worker.postMessage(job.m, job.transfer);
  };
  const next = () => {
    for (const h of hands) if (!h.job && waiting.length) give(h, /** @type {Job} */ (waiting.shift()));
    while (waiting.length && hands.size < most) give(made(), /** @type {Job} */ (waiting.shift()));
  };
  const made = () => {
    /** @type {Hand} */
    const h = { worker: new Worker(WORKER, { workerData: { role }, execArgv: ["--no-warnings"] }), job: null };
    h.worker.on("message", (out) => {
      if (!out.id) return; // a word to all, not a unit's answer
      const job = h.job;
      h.job = null;
      if (out.error) job?.fail(Object.assign(new Error(out.error), { code: out.code }));
      else job?.done(out);
      next();
    });
    const gone = (/** @type {any} */ e) => {
      if (!hands.delete(h)) return;
      h.job?.fail(e instanceof Error ? e : new Error("the copier's thread ended"));
      if (!closed) next();
    };
    h.worker.on("error", gone);
    h.worker.on("exit", gone);
    hands.add(h);
    return h;
  };

  return {
    /** One unit's work, answered as it is done. @param {any} m @param {any[]} [transfer] @returns {Promise<any>} */
    do: (m, transfer = []) =>
      new Promise((done, fail) => {
        if (closed) return fail(new Error("the copier is stopping"));
        waiting.push({ m: { ...m, id: ++seq }, transfer, done, fail });
        next();
      }),
    /** A word to every hand, heard before the units given from here on. @param {any} m */
    all(m) {
      for (const h of hands) h.worker.postMessage({ ...m, id: 0 });
    },
    async close() {
      closed = true;
      for (const j of waiting.splice(0)) j.fail(new Error("the copier is stopping"));
      await Promise.all([...hands].map((h) => h.worker.terminate()));
    },
  };
}
