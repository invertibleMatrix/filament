// @ts-check
// A copy's two ends coupled (copier.js): the side that has the files (source.js) and the side that takes them
// (landing.js), one of them here and the other over the wire or both here, each asked by the same calls — so sending
// and fetching are one piece of work. It goes in passes: the folders read, their list sent, what the other side lacks
// sent, both sides' digests compared; a file that changed as it was read is the next pass's. Every call may be made
// twice, so a cut anywhere costs the units under way and nothing else.
import { setTimeout as sleep } from "node:timers/promises";
import { PACK_FILES, PACK_NAMES, UNIT_BYTES, copyFailure } from "../../core/move-wire.js";
import { HELD_MOST } from "./landing.js";

/** How many units are under way at once: enough to fill a link whose answers take a tenth of a second. */
export const STREAMS = 8;
/** How many while a chat works on either machine: its disk and its link are the chat's first. */
export const BESIDE_STREAMS = 3;
/** How long the other machine is taken to be at work after it said so, and how often a stream held back looks again. */
const BUSY_MS = 3000;
const LOOK_AGAIN_MS = 250;
/** How many large files are said whole in one call. */
const WHOLE_AT_ONCE = 32;
/** How many times one unit is sent whose bytes came wrong, and how many passes one file may fail in. */
const TRIES = 3;
/** How many passes are made for files that keep changing before that is said. */
const PASSES = 5;
/** How often it says how far it is. */
const SAID_MS = 250;
/** How many files that keep changing are named. */
const MOVING_NAMED = 50;

/**
 * One end of a copy: a call's head and bytes in, its answer's head and bytes out (sides.js `endOf`, far-side.js).
 * @typedef {(head: any, body?: Uint8Array | null) => Promise<{ head: any, body: Uint8Array | null }>} End
 * @typedef {{ phase: "look" | "list" | "send" | "check", pass: number, files: number, bytes: number, doneFiles: number, doneBytes: number, sentBytes: number }} Progress
 *   `bytes` of `files` to send in this pass, `doneBytes` of them there, `sentBytes` what went over the wire for them
 * @typedef {{ settled: boolean, passes: number, files: number, bytes: number, sentBytes: number, digest: string, moving: string[] }} Copied
 *   `settled`: both sides hold the same; `files` and `bytes`: what was sent; `moving`: files that changed as they were read
 */

/**
 * Copy until both sides hold the same, or the files keep changing.
 * @param {{ source: End, landing: End, signal: AbortSignal, onProgress?: (p: Progress) => void, pace?: () => number, passes?: number }} o
 *   `pace`: how many units may be under way now, asked as each is taken: none is a pause
 * @returns {Promise<Copied>}
 */
export async function copy({ source, landing, signal, onProgress = () => {}, pace = () => STREAMS, passes = PASSES }) {
  /** When the other machine last said a chat works there. */
  let busy = -BUSY_MS;
  const heard = (/** @type {{ head: any, body: Uint8Array | null }} */ { head: { busy: now, ...head }, body }) => {
    if (now) busy = performance.now();
    return { head, body };
  };
  const from = async (/** @type {any} */ head) => (signal.throwIfAborted(), heard(await source(head)));
  const to = async (/** @type {any} */ head, /** @type {Uint8Array | null} */ body = null) => (signal.throwIfAborted(), heard(await landing(head, body)).head);
  const allowed = () => Math.min(pace(), performance.now() - busy < BUSY_MS ? BESIDE_STREAMS : STREAMS);
  /** @type {Progress} */
  const at = { phase: "look", pass: 0, files: 0, bytes: 0, doneFiles: 0, doneBytes: 0, sentBytes: 0 };
  let said = 0;
  /** @param {Partial<Progress>} [p] @param {boolean} [now] */
  const say = (p = {}, now = false) => {
    Object.assign(at, p);
    if (!now && Date.now() - said < SAID_MS) return;
    said = Date.now();
    onProgress({ ...at });
  };
  let st;
  do st = await to({ op: "state" });
  while (st.more);
  let pass = Number(st.pass);
  /** In how many passes each file failed there, and why. @type {Map<string, { times: number, code: string }>} */
  const failing = new Map();
  const sum = { files: 0, bytes: 0, sentBytes: 0 };

  for (let n = 1; ; n++) {
    pass++;
    say({ phase: "look", pass: n, files: 0, bytes: 0, doneFiles: 0, doneBytes: 0, sentBytes: 0 }, true);
    for (let look; !(look = (await from({ op: "scan", pass })).head).done; ) say({ files: look.files, bytes: look.bytes });
    const amiss = (await from({ op: "amiss", platform: st.platform, links: st.links })).head;
    if (amiss.files.length) throw copyFailure(`${amiss.files.length + amiss.more === 1 ? "one file" : `${amiss.files.length + amiss.more} files`} cannot be copied to that machine`, "AMISS", amiss.files, amiss.more);

    say({ phase: "list" }, true);
    let count = 0;
    for (let after = ""; ; ) {
      const page = (await from({ op: "rows", after })).head;
      count += page.rows.length;
      await to({ op: "rows", pass, rows: page.rows });
      if (!page.next) break;
      after = page.next;
    }
    while ((await to({ op: "clear", pass, count })).more) say();

    /** @type {Set<string>} */
    const moving = new Set();
    /** @type {{ path: string, code: string }[]} */
    const failed = [];
    // The project's own folder first: a worktree of it borrows there what is equal, and that is sent once.
    for (const [i, root] of st.roots.entries()) {
      while ((await to({ op: "borrow", pass, root })).more) say();
      await sendLacking({ from, to, pass, root, first: i === 0, allowed, signal, say, at, moving, failed });
    }
    sum.files += at.doneFiles;
    sum.bytes += at.doneBytes;
    sum.sentBytes += at.sentBytes;

    say({ phase: "check" }, true);
    for (let step = null; ; ) {
      const f = await to({ op: "finish", pass, at: step });
      failed.push(...f.failed);
      if (!(step = f.at)) break;
      say();
    }
    /** @type {{ path: string, code: string }[]} */
    const again = [];
    for (const f of failed) {
      if (f.code === "STALE" || f.code === "BLOCKS") {
        moving.add(f.path);
        continue;
      }
      const times = (failing.get(f.path)?.times ?? 0) + 1;
      failing.set(f.path, { times, code: f.code });
      if (times >= (f.code === "LOST" ? 2 : TRIES)) again.push(f);
    }
    const lost = again.filter((f) => f.code === "LOST");
    if (lost.length) throw copyFailure("something on that machine takes files away as they arrive", "LOST", lost);
    if (again.length) throw copyFailure("files could not be written on that machine", "WRITE", again);

    const there = await to({ op: "digest", pass });
    if (!there.lacks && !moving.size && !failed.length) {
      const here = (await from({ op: "digest" })).head;
      if (!here.open && here.digest === there.digest) return { settled: true, passes: n, ...sum, digest: there.digest, moving: [] };
    }
    if (n >= passes) return { settled: false, passes: n, ...sum, digest: "", moving: [...moving].slice(0, MOVING_NAMED) };
  }
}

/**
 * What the other side lacks of a root, sent: small files in packs, large ones in blocks, several units at once.
 * @param {{ from: (head: any) => Promise<{ head: any, body: Uint8Array | null }>, to: (head: any, body?: Uint8Array | null) => Promise<any>, pass: number, root: string, first: boolean, allowed: () => number,
 *   signal: AbortSignal, say: (p?: Partial<Progress>, now?: boolean) => void, at: Progress, moving: Set<string>, failed: { path: string, code: string }[] }} o
 */
async function sendLacking({ from, to, pass, root, first: opens, allowed, signal, say, at, moving, failed }) {
  /** @typedef {{ path: string, size: number, left: number, wrong: boolean }} Large */
  /** @typedef {{ paths: string[], hashes: Record<string, string> } | { large: Large, i: number, has: string | null }} Unit */
  /** Large files whose every block went, to be said whole. @type {Large[]} */
  const ready = [];

  /** Every unit there is to send, made as they are asked for: the list is read a page at a time. @returns {AsyncGenerator<Unit>} */
  async function* units() {
    /** @type {{ paths: string[], hashes: Record<string, string> }} */
    let pack = { paths: [], hashes: {} };
    let bytes = 0;
    let names = 0;
    for (let after = "", first = true; first || after; first = false) {
      const page = await to({ op: "lacks", pass, root, after });
      if (page.all && opens) say({ phase: "send", files: page.all.files, bytes: page.all.bytes }, true);
      after = page.next;
      for (const [path, size, held] of page.files) {
        if (size > UNIT_BYTES) {
          const n = Math.ceil(size / UNIT_BYTES);
          const large = { path, size, left: n, wrong: false };
          /** @type {Uint8Array | null} */
          let has = null;
          for (let i = 0; i < n; i++) {
            const here = i % HELD_MOST;
            if (held && !here) has = await heldOf(path, i, Math.min(HELD_MOST, n - i));
            const h = has?.subarray(here * 32, here * 32 + 32);
            yield { large, i, has: h?.some((b) => b !== 0) ? Buffer.from(h).toString("base64") : null };
          }
          continue;
        }
        if (pack.paths.length && (bytes + size > UNIT_BYTES || pack.paths.length >= PACK_FILES || names + path.length > PACK_NAMES)) {
          yield pack;
          pack = { paths: [], hashes: {} };
          bytes = names = 0;
        }
        pack.paths.push(path);
        if (held) pack.hashes[path] = held;
        bytes += size;
        names += path.length;
      }
    }
    if (pack.paths.length) yield pack;
  }
  const heldOf = async (/** @type {string} */ path, /** @type {number} */ from, /** @type {number} */ count) => Buffer.from((await to({ op: "held", path, from, count })).held, "base64");

  /** One unit read there and put here, sent again where its bytes came wrong. @param {any} ask @param {(head: any) => void} read */
  const carry = async (ask, read) => {
    for (let tries = 1; ; tries++) {
      const { head, body } = await from({ op: "unit", press: true, ...ask });
      for (const m of head.moved) moving.add(m.path);
      if (head.kind === "pack" ? !head.files.length : head.skip || head.moved.length) return read(head);
      try {
        const out = await to({ ...head, op: "put" }, body);
        at.sentBytes += body?.length ?? 0;
        failed.push(...out.failed);
        const not = new Set(out.failed.map((/** @type {any} */ f) => f.path));
        return read({ ...head, files: head.files?.filter((/** @type {any} */ f) => !not.has(f.path)), failed: out.failed });
      } catch (/** @type {any} */ e) {
        if (e?.code !== "HASH" || tries >= TRIES) throw e;
      }
    }
  };
  /** @param {Large[]} files */
  const sayWhole = async (files) => {
    const { head } = await from({ op: "whole", paths: files.map((f) => f.path) });
    for (const m of head.moved) moving.add(m.path);
    if (!head.files.length) return;
    const out = await to({ op: "whole", files: head.files });
    failed.push(...out.failed);
    say({ doneFiles: at.doneFiles + head.files.length - out.failed.length });
  };
  /** @param {Unit} u */
  const send = async (u) => {
    if ("paths" in u) {
      return carry({ kind: "pack", paths: u.paths, hashes: u.hashes }, (head) => {
        let bytes = 0;
        for (const f of head.files) bytes += f.size;
        say({ doneFiles: at.doneFiles + head.files.length, doneBytes: at.doneBytes + bytes });
      });
    }
    const { large, i, has } = u;
    await carry({ kind: "block", path: large.path, i, has }, (head) => {
      if (head.moved.length || head.failed?.length) large.wrong = true;
      else say({ doneBytes: at.doneBytes + Math.min(UNIT_BYTES, large.size - i * UNIT_BYTES) });
    });
    if (!--large.left && !large.wrong) ready.push(large);
    if (ready.length >= WHOLE_AT_ONCE) await sayWhole(ready.splice(0));
  };

  const list = units();
  // One failure ends them all, once each has let go of the unit it is on.
  /** @type {any} */
  let ended = null;
  let over = false;
  await Promise.all(
    Array.from({ length: STREAMS }, async (_, i) => {
      try {
        for (;;) {
          while (!ended && !over && i >= allowed()) await sleep(LOOK_AGAIN_MS, undefined, { signal }).catch(() => signal.throwIfAborted());
          const u = ended || over ? null : await list.next();
          if (!u || u.done) break;
          await send(u.value);
        }
        over = true;
      } catch (e) {
        ended ??= e;
      }
    }),
  );
  if (ended?.code === "ENOSPC" || ended?.code === "EDQUOT") throw copyFailure("the drive the project is copied to is full: make room on it, and the copy goes on from where it stopped", "FULL");
  if (ended) throw ended;
  signal.throwIfAborted();
  if (ready.length) await sayWhole(ready.splice(0));
}
