// @ts-check
// A chat's package on the server's side (Continue on another machine), its threads in it: which stores hold the chats'
// files, and the thread that packs, stages or settles it (services/memory/chat-hand.js), so the server answers meanwhile.
// What the chats' rows are, and what of them stays behind, is services/memory/chat-pack.js's to say.
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { flowsFile } from "../../services/flow-store.js";

const HAND = new URL("../../services/memory/chat-hand.js", import.meta.url);

/** @typedef {import("../../services/memory/chat-pack.js").Packed} Packed @typedef {import("../../services/memory/chat-pack.js").Store} Store */

/**
 * @param {{ archive: () => import("../../services/memory/archive.js").Archive, results: import("../result-store.js").ResultStore | null,
 *   notes: import("../../services/task-notes.js").TaskNotes | null, artifacts: import("../../services/artifacts.js").ArtifactStore | null,
 *   flows?: import("../../services/flow-store.js").FlowStore | null, 
 *   machine?: () => string, me?: () => string, apart?: (id: string) => boolean, modelAway?: (name: string) => string,
 *   reread?: (id: string) => void, arrived?: (id: string) => void }} o  `machine`: this one's name, where the chats' other correspondents stay; `me`: its mark in the group (claim-sync.js); `apart`:
 *   whether one's words, its name among them, are its own alone; `modelAway`: a chat's model by its name there
 *   (engine.js `modelAway`); `reread`: a chat's rows may be others now, for what else knew the ones before; `arrived`: told of each chat that is here, asked again too (chat-arrival.js)
 */
export function createChatPackages({ archive, results, notes, artifacts, flows = null, machine = () => "", me = () => "", apart = () => false, modelAway = (name) => name, reread = () => {}, arrived = () => {} }) {
  /** The folders the chats' files are in, on this machine. @param {readonly string[]} ids @param {string[]} [made]  their artifacts, by name; the whole store without @returns {Store[]} */
  const storesOf = (ids, made) => [
    ...ids.flatMap((id) => {
      const kept = notes?.folder(id);
      return [
        ...(results ? [{ name: "results", dir: results.folder(`chain:${id}`), under: id }] : []),
        ...(kept ? [{ name: "notes", dir: kept, under: id }] : []),
        ...(flows?.dir ? [{ name: "flows", dir: flows.dir, file: flowsFile(id) }] : []),
      ];
    }),
    ...(!artifacts ? [] : made ? made.map((name) => ({ name: "artifacts", dir: join(artifacts.dir, name), under: name })) : [{ name: "artifacts", dir: artifacts.dir }]),
  ];

  /** The chats' models, each with its name there. @param {readonly string[]} ids */
  const modelsAway = (ids) => {
    const a = archive();
    const names = ids.flatMap((id) => [a.chainHead(id)?.model, /** @type {any} */ (a.chainSettings(id)).model?.name]).filter((n) => typeof n === "string");
    return new Map(names.map((n) => [n, modelAway(n)]));
  };

  /**
   * One piece of the thread's work, answered as it is done; a signal ends it between two writes.
   * @param {string} op @param {Record<string, any>} o @param {AbortSignal} [signal] @returns {Promise<any>}
   */
  const hand = (op, o, signal) =>
    new Promise((done, fail) => {
      signal?.throwIfAborted();
      const a = archive();
      const state = new Int32Array(new SharedArrayBuffer(4));
      const worker = new Worker(HAND, { workerData: { ...o, op, state, file: a.file, key: a.key, secretKey: a.secretKey, drive: a.drive }, execArgv: ["--no-warnings"] });
      const stop = () => {
        Atomics.store(state, 0, 1);
        Atomics.notify(state, 0);
      };
      signal?.addEventListener("abort", stop, { once: true });
      /** @type {{ done?: any, error?: string, code?: string }} */
      let said = { error: "the chat's thread ended before its work did" };
      worker.on("message", (m) => void (said = m));
      worker.on("error", (e) => void (said = { error: String(e?.message || e) }));
      // Answered as the thread is gone, and its hold on the archive with it.
      worker.on("exit", () => {
        signal?.removeEventListener("abort", stop);
        if (!said.error) done(said.done);
        else if (said.code === "STOPPED") fail(signal?.reason ?? new Error(said.error));
        else fail(Object.assign(new Error(said.error), { code: said.code }));
      });
    });

  return {
    /**
     * A chat and its threads (`ids`, the chat first: core/threads.js `threadFamily`) packed into the folder `out`, sealed
     * with `seal` (32 bytes, the transfer's own). Packed again there, only what changed is written.
     * @param {readonly string[]} ids @param {{ out: string, seal: Buffer, signal?: AbortSignal }} o @returns {Promise<Packed>}
     */
    pack: (ids, { out, seal, signal }) => {
      archive().sync.nameWith(ids);
      return hand("pack", { ids, out, seal, machine: machine(), named: archive().tiedTo(ids).filter((id) => !apart(id)), models: modelsAway(ids), stores: storesOf(ids, [...new Set(ids.flatMap((id) => artifacts?.ofChat(id) ?? []))]) }, signal);
    },

    /**
     * A package taken into an archive of its own in the folder `at`, which is made anew, and proven to read as the chats
     * that were packed. This machine's archive is not written. @param {{ from: string, seal: Buffer, at: string, signal?: AbortSignal }} o @returns {Promise<Packed>}
     */
    stage: ({ from, seal, at, signal }) => hand("stage", { from, seal, at }, signal),

    /**
     * The staged chats put in this machine's archive and their files in their stores, by the transfer that brought them:
     * asked again, it goes on from where it was, and is done once. → whether they were put there now, and the artifacts
     * of theirs that this machine has otherwise, each left as it is here.
     * @param {{ at: string, ids: readonly string[], transfer: string, projects: string[], works?: (string | null)[], homes: import("../../core/chat-rows.js").Home[],
     *   went?: Omit<import("../../core/move-note.js").WentTo, "id" | "homes" | "turn" | "told">, back?: boolean, signal?: AbortSignal }} o
     *   `ids`: the package's chats, and `projects`, what each of its projects is here, both in its order; `homes`: each
     *   folder the chats worked in, and where that stands here; `went`: the machines it went between, and what stayed
     *   behind, for each chat's agent; `back`: chats that left this machine come back, and each takes the place of the
     *   copy that was kept to read
     */
    async settle({ at, ids, transfer, projects, works = [], homes, went, back = false, signal }) {
      const a = archive();
      const came = await readdir(join(at, "files", "artifacts")).catch(() => /** @type {string[]} */ ([]));
      /** @type {{ put: boolean, apart: string[] }} */
      let done;
      let put = true;
      try {
        done = (await hand("settle", { at, ids, transfer, projects, works, homes, went, back, me: me(), stores: storesOf(ids), chars: a.index ? a.caps.inputChars : 0 }, signal));
        put = done.put;
      } finally {
        // Cut short, it may have written some of it: what each knew before is read again. Put there already, a chat may be at work by now.
        for (const id of put ? ids : []) {
          a.chainArrived(id);
          results?.reread(`chain:${id}`);
          notes?.reread(id);
          flows?.reread(id);
          reread(id);
        }
        for (const name of came) artifacts?.reread(name);
      }
      for (const id of ids) arrived(id);
      return done;
    },
  };
}

/** @typedef {ReturnType<typeof createChatPackages>} ChatPackages */
