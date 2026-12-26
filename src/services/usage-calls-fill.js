// @ts-check
// The calls the request log still holds, as the lines `usage-calls/` keeps (usage-calls.js), on a thread of their own:
// up to 300 MB is read, whole records with their bodies. Every file is opened before the first is read, so a rotation
// meanwhile moves none of them out of reach; a call met twice is one. Who asked for a call is known once what began it
// was read, and a turn's own line comes after its calls': the askers are worked out at the end.
import { closeSync, openSync, readSync } from "node:fs";
import { parentPort, workerData } from "node:worker_threads";
import { isModelCall } from "../core/turn-facts.js";
import { isMemoryRecord, localDay } from "./daily-usage.js";
import { clientOf, logGenerationFiles } from "./records.js";
import { rowOf } from "./usage-calls.js";

const CHUNK = 4 * 1024 * 1024;

/** Each line of a file, one at a time. @param {number} fd @param {(line: Buffer) => void} each */
function eachLine(fd, each) {
  const piece = Buffer.allocUnsafe(CHUNK);
  /** @type {Buffer[]} */
  let begun = [];
  for (let n; (n = readSync(fd, piece, 0, CHUNK, null)) > 0; ) {
    let from = 0;
    for (let nl; (nl = piece.subarray(0, n).indexOf(0x0a, from)) >= 0; from = nl + 1) {
      const end = piece.subarray(from, nl);
      each(begun.length ? Buffer.concat([...begun, end]) : end);
      begun = [];
    }
    if (from < n) begun.push(Buffer.from(piece.subarray(from, n)));
  }
}

/** @param {string} log  the request log's current file @returns {Record<string, import("./usage-calls.js").CallRow[]>} */
export function callsInLog(log) {
  const files = logGenerationFiles(log).map((path) => openSync(path, "r"));
  /** What the walk to a call's asker reads of each record. @type {Map<string, any>} */
  const kept = new Map();
  /** @type {Map<string, any>} */
  const calls = new Map();
  try {
    for (const fd of files)
      eachLine(fd, (line) => {
        let rec;
        try {
          rec = JSON.parse(line.toString("utf8"));
        } catch {
          return;
        }
        if (!rec?.id || !rec.ts || rec.status === "pending") return;
        const { id, agentOf, subagentOf, parentRequest, api, ua } = rec;
        kept.set(id, { id, agentOf, subagentOf, parentRequest, api, ua });
        if (isMemoryRecord(rec)) calls.set(id, { row: rowOf(rec) });
        else if (isModelCall(rec)) calls.set(id, { row: rowOf(rec), project: rec.memory?.project || null });
      });
  } finally {
    for (const fd of files) closeSync(fd);
  }
  /** @type {Record<string, import("./usage-calls.js").CallRow[]>} */
  const days = {};
  for (const [id, { row, project }] of calls) {
    if (row.r == null) {
      row.w = clientOf(kept.get(id), (up) => kept.get(up));
      if (project) row.j = project;
    }
    (days[localDay(new Date(row.t))] ||= []).push(row);
  }
  return days;
}

if (workerData?.log) parentPort?.postMessage(callsInLog(workerData.log));
